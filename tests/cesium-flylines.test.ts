import assert from "node:assert/strict";
import { test } from "node:test";
import { Cartesian3, Cartographic } from "cesium";
import { advanceFlylineTime, createFlylineRoute, FLYLINE_CYCLE, flylineProgress, interpolateFlyline } from "../src/cesium/flylineMath.ts";

const START = Cartographic.fromDegrees(114.305, 30.593);
const END = Cartographic.fromDegrees(116.407, 39.904);

test("飞线连接指定城市，起终点离地 6 km", (): void => {
  const route = createFlylineRoute(START, END);
  assert.equal(route.length, 257);
  const first = Cartographic.fromCartesian(route[0]);
  const last = Cartographic.fromCartesian(route[route.length - 1]);
  assert.ok(Math.abs(first.longitude - START.longitude) < 1e-9);
  assert.ok(Math.abs(first.latitude - START.latitude) < 1e-9);
  assert.ok(Math.abs(last.longitude - END.longitude) < 1e-9);
  assert.ok(Math.abs(last.latitude - END.latitude) < 1e-9);
  assert.ok(Math.abs(first.height - 6000) < 0.01);
  assert.ok(Math.abs(last.height - 6000) < 0.01);
  assert.ok(Cartographic.fromCartesian(route[128]).height > 200_000);
});

test("弧长重采样使纹理进度与三维路程一致", (): void => {
  const route = createFlylineRoute(START, END);
  const lengths = route.slice(1).map((point: Cartesian3, index: number): number => Cartesian3.distance(route[index], point));
  const average = lengths.reduce((sum: number, length: number): number => sum + length, 0) / lengths.length;
  assert.ok((Math.max(...lengths) - Math.min(...lengths)) / average < 0.001);
});

test("光点在相邻顶点间连续插值，不按采样索引跳动", (): void => {
  const route = createFlylineRoute(START, END);
  const sample = interpolateFlyline(route, 50.25 / 256, new Cartesian3());
  const expected = Cartesian3.lerp(route[50], route[51], 0.25, new Cartesian3());
  assert.ok(Cartesian3.distance(sample, expected) < 1e-8);
  assert.ok(Cartesian3.distance(sample, route[50]) > 100);
  const next = interpolateFlyline(route, 50.26 / 256, new Cartesian3());
  assert.ok(Cartesian3.distance(next, sample) > 0);
  assert.ok(Cartesian3.distance(next, sample) < 100);
  assert.ok(Cartesian3.equals(interpolateFlyline(route, -1, new Cartesian3()), route[0]));
  assert.ok(Cartesian3.equals(interpolateFlyline(route, 2, new Cartesian3()), route[256]));
});

test("调速只改变后续时间增量，不重算历史相位", (): void => {
  const elapsed = 3.5;
  assert.equal(advanceFlylineTime(elapsed, 0, 3, false), elapsed);
  assert.equal(advanceFlylineTime(elapsed, 0.02, 2, false), elapsed + 0.04);
  assert.equal(flylineProgress(advanceFlylineTime(elapsed, 0, 3, false), 7, 0.2), flylineProgress(elapsed, 7, 0.2));
});

test("暂停保持统一时间，后台恢复限制单帧跳跃", (): void => {
  assert.equal(advanceFlylineTime(4, 60, 3, true), 4);
  assert.equal(advanceFlylineTime(4, 60, 1, false), 4.1);
  assert.equal(advanceFlylineTime(4, -1, 1, false), 4);
});

test("循环给尾光预留离开终点的空间，错相位航线保持独立", (): void => {
  assert.ok(flylineProgress(9.1, 7, 0) > 1);
  assert.ok(Math.abs(flylineProgress(7 * FLYLINE_CYCLE, 7, 0)) < 1e-10);
  assert.notEqual(flylineProgress(0, 7, 0.12), flylineProgress(0, 7, 0.39));
});

test("飞线分段数必须为正整数，不能截断终点或进入无限循环", (): void => {
  for (const segments of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws((): Cartesian3[] => createFlylineRoute(START, END, segments), RangeError);
  }
});

test("同一地点的飞线保持静止，不生成没有路程的高空往返", (): void => {
  const route = createFlylineRoute(START, Cartographic.clone(START), 8);
  assert.equal(route.length, 9);
  for (const point of route) assert.ok(Cartesian3.equalsEpsilon(point, route[0], 1e-12));
  assert.ok(Math.abs(Cartographic.fromCartesian(route[0]).height - 6000) < 0.01);
});

test("单点路径复制到输出对象，空路径和无效进度明确报错", (): void => {
  const point = Cartesian3.fromDegrees(111, 30);
  const result = new Cartesian3();
  assert.equal(interpolateFlyline([point], 0.5, result), result);
  assert.deepEqual(result, point);
  assert.notEqual(result, point);
  assert.throws((): Cartesian3 => interpolateFlyline([], 0.5, result), RangeError);
  assert.throws((): Cartesian3 => interpolateFlyline([point], Number.NaN, result), RangeError);
});

test("飞线时间拒绝无效周期和非有限参数，负相位仍归一化", (): void => {
  for (const duration of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws((): number => flylineProgress(1, duration, 0), RangeError);
  }
  assert.throws((): number => advanceFlylineTime(0, Number.NaN, 1, false), RangeError);
  assert.throws((): number => advanceFlylineTime(0, 0.1, -1, false), RangeError);
  const progress = flylineProgress(-1, 7, -0.3);
  assert.ok(progress >= 0 && progress < FLYLINE_CYCLE);
  const largeProgress = flylineProgress(1e308, 0.1, 1e308);
  assert.ok(largeProgress >= 0 && largeProgress < FLYLINE_CYCLE);
});
