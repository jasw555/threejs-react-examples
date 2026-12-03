import assert from "node:assert/strict";
import { test } from "node:test";
import { Cartesian3, Ellipsoid, Matrix4, Transforms } from "cesium";
import { formatArea, formatDistance, measureLocalPolygon, measureSurfaceDistance } from "../src/cesium/measurements.ts";

function closeTo(actual: number, expected: number, tolerance: number): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `期望 ${expected} ± ${tolerance}，实际 ${actual}`);
}

function localSquare(side: number): Cartesian3[] {
  const transform = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(114.3, 30.59));
  return [[0, 0], [side, 0], [side, side], [0, side]].map(([east, north]: number[]): Cartesian3 => {
    const world = Matrix4.multiplyByPoint(transform, new Cartesian3(east, north, 0), new Cartesian3());
    const surface = Ellipsoid.WGS84.scaleToGeodeticSurface(world);
    assert.ok(surface);
    return surface;
  });
}

test("空路径、单点及重合点距离为零", (): void => {
  const point = Cartesian3.fromDegrees(114.3, 30.59);
  assert.equal(measureSurfaceDistance([]), 0);
  assert.equal(measureSurfaceDistance([point]), 0);
  assert.equal(measureSurfaceDistance([point, point]), 0);
});

test("WGS84 赤道一度弧长符合半长轴解析值", (): void => {
  const points = [Cartesian3.fromDegrees(0, 0), Cartesian3.fromDegrees(1, 0)];
  closeTo(measureSurfaceDistance(points), 6378137 * Math.PI / 180, 0.001);
});

test("多段路径累计长度且忽略顶点高度", (): void => {
  const points = [0, 1, 2].map((longitude: number): Cartesian3 => Cartesian3.fromDegrees(longitude, 0, 500));
  closeTo(measureSurfaceDistance(points), 2 * 6378137 * Math.PI / 180, 0.001);
});

test("少于三个顶点不形成面积", (): void => {
  assert.deepEqual(measureLocalPolygon([]), { area: 0, span: 0 });
  assert.deepEqual(measureLocalPolygon(localSquare(1000).slice(0, 2)), { area: 0, span: 0 });
});

test("武汉附近一公里方形的 ENU 面积与理论值一致", (): void => {
  const result = measureLocalPolygon(localSquare(1000));
  closeTo(result.area, 1_000_000, 0.1);
  closeTo(result.span, Math.sqrt(2) * 1000, 0.1);
});

test("多边形逆序及三角划分保持面积", (): void => {
  const square = localSquare(1000);
  const area = measureLocalPolygon(square).area;
  closeTo(measureLocalPolygon([...square].reverse()).area, area, 0.0001);
  closeTo(measureLocalPolygon(square.slice(0, 3)).area, area / 2, 0.1);
});

test("闭合环和连续重复顶点不改变局部投影面积", (): void => {
  const square = localSquare(50_000);
  const expected = measureLocalPolygon(square);
  assert.deepEqual(measureLocalPolygon([...square, Cartesian3.clone(square[0])]), expected);
  assert.deepEqual(measureLocalPolygon([square[0], square[0], ...square.slice(1)]), expected);
});

test("测量拒绝非有限坐标和不能投影的地心点", (): void => {
  const square = localSquare(1000);
  for (const invalid of [Cartesian3.ZERO, new Cartesian3(Number.NaN, 1, 2)]) {
    assert.throws((): number => measureSurfaceDistance([square[0], invalid]), RangeError);
    assert.throws(() => measureLocalPolygon([square[0], square[1], invalid]), RangeError);
  }
});

test("大范围多边形会返回超过建议范围的跨度", (): void => {
  assert.ok(measureLocalPolygon(localSquare(100_000)).span > 100_000);
});

test("距离与面积单位按量级切换", (): void => {
  assert.equal(formatDistance(150), "150.0 m");
  assert.equal(formatDistance(1500), "1.50 km");
  assert.equal(formatArea(250), "250.0 m²");
  assert.equal(formatArea(2_500_000), "2.500 km²");
});
