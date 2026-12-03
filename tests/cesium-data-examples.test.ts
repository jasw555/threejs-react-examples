import assert from "node:assert/strict";
import { test } from "node:test";
import { Cartesian3, Cartographic, Clock, ClockRange, ClockStep, CzmlDataSource, JulianDate, Math as CesiumMath } from "cesium";
import { classifySampleValue, createCzmlSample, createSamplePoints, createThematicCells, CZML_START, readSampleScore } from "../src/cesium/dataSamples.ts";
import type { SamplePoint, ThematicCell } from "../src/cesium/dataSamples.ts";
import { convertLocalOffset } from "../src/cesium/dataCoordinates.ts";
import { convexPolygon, createGeoJsonDraft, exportGeoJsonDraft } from "../src/cesium/dataGeoJson.ts";
import type { GeoCoordinate } from "../src/cesium/dataGeoJson.ts";
import { preserveDataClock } from "../src/cesium/dataClock.ts";
import { createDataRequestGuard } from "../src/cesium/dataRequests.ts";

test("合成聚合点和批量点数量准确、确定且属性有效", (): void => {
  for (const clustered of [true, false]) {
    const points = createSamplePoints(clustered ? 360 : 30_000, clustered);
    assert.equal(points.length, clustered ? 360 : 30_000);
    assert.equal(new Set(points.map((point: SamplePoint): string => point.id)).size, points.length);
    assert.deepEqual(points.slice(0, 10), createSamplePoints(10, clustered));
    for (const point of points) {
      assert.ok(Number.isFinite(point.longitude) && point.longitude >= -180 && point.longitude <= 180);
      assert.ok(Number.isFinite(point.latitude) && point.latitude >= -90 && point.latitude <= 90);
      assert.ok(Number.isInteger(point.value) && point.value >= 0 && point.value <= 100);
    }
  }
  for (const invalid of [0, -1, 3.5, NaN, Infinity, 30_001]) assert.throws((): void => { createSamplePoints(invalid, false); }, RangeError);
});

test("专题分级阈值边界明确，属性读取不会将缺失或字符串数值伪装为零", (): void => {
  assert.equal(classifySampleValue(34.9, 70), 0);
  assert.equal(classifySampleValue(35, 70), 1);
  assert.equal(classifySampleValue(69.9, 70), 1);
  assert.equal(classifySampleValue(70, 70), 2);
  assert.equal(classifySampleValue(90, 70), 2);
  assert.equal(readSampleScore({ score: 0 }), 0);
  for (const invalid of [null, {}, { score: "70" }, { score: NaN }, { score: Infinity }]) assert.equal(readSampleScore(invalid), undefined);
  const cells = createThematicCells();
  assert.equal(cells.length, 30);
  assert.equal(new Set(cells.map((cell: ThematicCell): string => cell.id)).size, cells.length);
  assert.deepEqual(new Set(cells.map((cell: ThematicCell): number => classifySampleValue(cell.score, 70))), new Set([0, 1, 2]));
});

test("实际 CzmlDataSource 可解析内存数据并按文档时钟插值三条轨迹", async (): Promise<void> => {
  // 解析器把 Image 构造器作为类型标识；本数据不含图像，此处仅补齐 Node 环境标识。
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Image");
  Object.defineProperty(globalThis, "Image", { configurable: true, value: class NodeImageToken {} });
  let source: CzmlDataSource;
  try { source = await CzmlDataSource.load(createCzmlSample()); }
  finally {
    if (descriptor) Object.defineProperty(globalThis, "Image", descriptor);
    else Reflect.deleteProperty(globalThis, "Image");
  }
  assert.equal(source.entities.values.length, 3);
  assert.equal(source.clock?.clockRange, ClockRange.LOOP_STOP);
  const start = JulianDate.fromIso8601(CZML_START);
  const middle = JulianDate.addSeconds(start, 60, new JulianDate());
  for (const entity of source.entities.values) {
    assert.ok(entity.path && entity.point);
    const first = entity.position?.getValue(start);
    const next = entity.position?.getValue(middle);
    assert.ok(first && next);
    assert.ok(Cartesian3.distance(first, next) > 10_000, "轨迹应实际随时钟移动");
    assert.ok(Cartographic.fromCartesian(first).height >= 9900, "轨迹应在地表之上");
  }
});

test("WGS84 原点与 ENU 偏移经过 ECEF 变换后可精确反算", (): void => {
  for (const [longitude, latitude] of [[0, 0], [114.3, 30.6], [-179.9, 70]]) {
    const offset = new Cartesian3(12_000, 8400, 5400);
    const result = convertLocalOffset(longitude, latitude, offset);
    assert.ok(Cartesian3.distance(offset, result.roundTrip) < 1e-6);
    assert.ok(Math.abs(Cartesian3.distance(result.origin, result.world) - Cartesian3.magnitude(offset)) < 1e-6);
    const geographic = Cartographic.fromCartesian(result.origin);
    assert.ok(Math.abs(CesiumMath.toDegrees(geographic.longitude) - longitude) < 1e-8);
    assert.ok(Math.abs(CesiumMath.toDegrees(geographic.latitude) - latitude) < 1e-8);
  }
});

test("GeoJSON 导出保留当前点线坐标，面外环闭合并采用逆时针方向", (): void => {
  const draft = createGeoJsonDraft();
  draft.point = [115, 31];
  draft.line.push([115.2, 31.2]);
  const exported = exportGeoJsonDraft(draft);
  assert.equal(exported.type, "FeatureCollection");
  assert.equal(exported.features.length, 3);
  assert.deepEqual(exported.features[0].geometry, { type: "Point", coordinates: [115, 31] });
  assert.deepEqual(exported.features[1].geometry, { type: "LineString", coordinates: draft.line });
  const polygon = exported.features[2].geometry;
  assert.equal(polygon.type, "Polygon");
  if (polygon.type !== "Polygon") throw new Error("面要素类型错误");
  const ring = polygon.coordinates[0];
  assert.deepEqual(ring[0], ring[ring.length - 1]);
  const area = ring.slice(1).reduce((sum: number, point: GeoCoordinate, index: number): number => sum + ring[index][0] * point[1] - point[0] * ring[index][1], 0);
  assert.ok(area > 0);
});

test("交互凸包排除内部点与重复点，退化多边形拒绝导出", (): void => {
  const cloud: GeoCoordinate[] = [[0, 0], [2, 0], [2, 2], [0, 2], [1, 1], [0, 0]];
  assert.deepEqual(convexPolygon(cloud), [[0, 0], [2, 0], [2, 2], [0, 2]]);
  const draft = createGeoJsonDraft();
  draft.polygon = [[0, 0], [1, 1], [2, 2]];
  assert.throws((): void => { exportGeoJsonDraft(draft); }, /非共线/);
});

test("取消后立即重试，旧请求迟到的结果及 finally 都不能影响新请求", async (): Promise<void> => {
  const requests = createDataRequestGuard((): boolean => true);
  const first = requests.begin();
  assert.ok(first);
  assert.equal(requests.begin(), undefined, "同一有效请求尚在加载时不重复连接");
  const response = Promise.withResolvers<string>();
  const rendered: string[] = [];
  const pending = response.promise.then((value: string): void => {
    if (first.isCurrent()) rendered.push(value);
  }).finally(first.finish);
  requests.cancel();
  assert.equal(first.signal.aborted, true);
  const second = requests.begin();
  assert.ok(second, "取消后不需要等待旧的 Cesium 解析完成，即可重试");
  response.resolve("已取消请求的解析结果");
  await pending;
  assert.deepEqual(rendered, [], "即使下载已完成且后续解析无法 abort，也不能回写过期结果");
  assert.equal(second.isCurrent(), true);
  assert.equal(requests.begin(), undefined, "旧请求的 finally 不能清掉新请求的加载锁");
  second.finish();
  assert.ok(requests.begin());
  requests.dispose();
});

test("场景销毁或 Viewer 失效后，在线请求不能继续写入或重新启动", (): void => {
  let active = true;
  const requests = createDataRequestGuard((): boolean => active);
  const pending = requests.begin();
  assert.ok(pending);
  active = false;
  assert.equal(pending.isCurrent(), false);
  pending.finish();
  assert.equal(requests.begin(), undefined);
  active = true;
  const next = requests.begin();
  assert.ok(next);
  requests.dispose();
  assert.equal(next.signal.aborted, true);
  assert.equal(next.isCurrent(), false);
  assert.equal(requests.begin(), undefined);
  requests.dispose();
});

test("CZML 退出时完整恢复模拟时钟，快照不受 JulianDate 原地修改影响", (): void => {
  const start = JulianDate.fromIso8601("2026-04-01T00:00:00Z");
  const stop = JulianDate.addHours(start, 4, new JulianDate());
  const current = JulianDate.addMinutes(start, 30, new JulianDate());
  const clock = new Clock({ startTime: start, stopTime: stop, currentTime: current,
    clockRange: ClockRange.CLAMPED, clockStep: ClockStep.TICK_DEPENDENT, multiplier: 12, shouldAnimate: false });
  const expectedStart = JulianDate.clone(clock.startTime);
  const expectedStop = JulianDate.clone(clock.stopTime);
  const expectedCurrent = JulianDate.clone(clock.currentTime);
  const restore = preserveDataClock(clock);
  JulianDate.addDays(clock.startTime, 3, clock.startTime);
  JulianDate.addDays(clock.stopTime, 3, clock.stopTime);
  JulianDate.addDays(clock.currentTime, 3, clock.currentTime);
  clock.clockRange = ClockRange.LOOP_STOP;
  clock.clockStep = ClockStep.SYSTEM_CLOCK_MULTIPLIER;
  clock.multiplier = 5;
  clock.shouldAnimate = true;
  restore();
  assert.ok(JulianDate.equals(clock.startTime, expectedStart));
  assert.ok(JulianDate.equals(clock.stopTime, expectedStop));
  assert.ok(JulianDate.equals(clock.currentTime, expectedCurrent));
  assert.equal(clock.clockRange, ClockRange.CLAMPED);
  assert.equal(clock.clockStep, ClockStep.TICK_DEPENDENT);
  assert.equal(clock.multiplier, 12);
  assert.equal(clock.shouldAnimate, false);
});

test("恢复系统时钟时保留 Cesium 的实时钟语义", (): void => {
  const clock = new Clock({ clockStep: ClockStep.SYSTEM_CLOCK });
  const restore = preserveDataClock(clock);
  clock.currentTime = JulianDate.fromIso8601(CZML_START);
  clock.multiplier = 4;
  clock.shouldAnimate = false;
  restore();
  assert.equal(clock.clockStep, ClockStep.SYSTEM_CLOCK);
  assert.equal(clock.multiplier, 1);
  assert.equal(clock.shouldAnimate, true);
  assert.ok(Math.abs(JulianDate.secondsDifference(clock.currentTime, JulianDate.now())) < 2);
});

test("GeoJSON 导出快照不会随着后续草稿编辑而被修改", (): void => {
  const draft = createGeoJsonDraft();
  const exported = exportGeoJsonDraft(draft);
  const snapshot = JSON.stringify(exported);
  draft.point[0] = 115;
  draft.line[0][0] = 115;
  draft.line.push([116, 32]);
  draft.polygon[0][0] = 115;
  assert.equal(JSON.stringify(exported), snapshot);
});

test("GeoJSON 拒绝非法坐标，凸包对零、一、两个点保持正确退化结果", (): void => {
  for (const coordinate of [[NaN, 30], [114, Infinity], [181, 30], [114, -91]] satisfies GeoCoordinate[]) {
    const draft = createGeoJsonDraft();
    draft.point = coordinate;
    assert.throws((): void => { exportGeoJsonDraft(draft); }, RangeError);
  }
  assert.deepEqual(convexPolygon([]), []);
  assert.deepEqual(convexPolygon([[2, 2], [2, 2]]), [[2, 2]]);
  assert.deepEqual(convexPolygon([[2, 2], [1, 1]]), [[1, 1], [2, 2]]);
});
