import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CITY_BUILDINGS, CITY_CENTER, CITY_LANDMARK, CITY_RIVER_POINTS, CITY_RIVER_WIDTH, CITY_ROADS, createDigitalCityData,
} from "../src/cesium/digitalCityData.ts";
import type { CityBuilding, CityRoad } from "../src/cesium/digitalCityData.ts";

interface Point { x: number; y: number }
interface Footprint extends Point { width: number; depth: number }
type Segment = readonly [Point, Point];

function segments(points: readonly Point[]): Segment[] {
  return points.slice(1).map((point: Point, index: number): Segment => [points[index], point]);
}

function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function intersects([a, b]: Segment, [c, d]: Segment): boolean {
  const separated = Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x)
    || Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y);
  return !separated && cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}

function pointDistance(point: Point, [start, end]: Segment): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const squaredLength = dx * dx + dy * dy;
  const fraction = squaredLength === 0 ? 0 : Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / squaredLength));
  return Math.hypot(point.x - start.x - fraction * dx, point.y - start.y - fraction * dy);
}

function corners(building: Footprint): Point[] {
  const left = building.x - building.width / 2;
  const right = building.x + building.width / 2;
  const bottom = building.y - building.depth / 2;
  const top = building.y + building.depth / 2;
  return [{ x: left, y: bottom }, { x: right, y: bottom }, { x: right, y: top }, { x: left, y: top }];
}

function rectangleDistance(building: Footprint, line: Segment): number {
  if (line.some((point: Point): boolean => Math.abs(point.x - building.x) <= building.width / 2
    && Math.abs(point.y - building.y) <= building.depth / 2)) return 0;
  const vertices = corners(building);
  const edges = segments([...vertices, vertices[0]]);
  if (edges.some((edge: Segment): boolean => intersects(edge, line))) return 0;
  return Math.min(...edges.flatMap((edge: Segment): number[] => [
    pointDistance(edge[0], line), pointDistance(edge[1], line), pointDistance(line[0], edge), pointDistance(line[1], edge),
  ]));
}

function assertFinitePoint(point: Point): void {
  assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), "坐标必须为有限数值");
}

test("数字城市相同种子确定且常量与默认工厂结果一致", (): void => {
  assert.deepEqual(createDigitalCityData(42), createDigitalCityData(42));
  assert.deepEqual(createDigitalCityData(), { buildings: CITY_BUILDINGS, roads: CITY_ROADS });
  assert.deepEqual(createDigitalCityData(), createDigitalCityData(20260908));
  assert.notDeepEqual(createDigitalCityData(42).buildings, createDigitalCityData(43).buildings);
});

test("数字城市建筑规模、位置和模拟业务指标符合约束", (): void => {
  assert.ok(Number.isFinite(CITY_CENTER.longitude) && Number.isFinite(CITY_CENTER.latitude));
  assert.ok(CITY_CENTER.longitude > 121 && CITY_CENTER.longitude < 122);
  assert.ok(CITY_CENTER.latitude > 31 && CITY_CENTER.latitude < 32);
  assert.ok(CITY_BUILDINGS.length >= 150 && CITY_BUILDINGS.length <= 220);
  assert.equal(new Set(CITY_BUILDINGS.map((building: CityBuilding): string => building.id)).size, CITY_BUILDINGS.length);
  assert.equal(CITY_BUILDINGS.filter((building: CityBuilding): boolean => building.alert).length, 3);
  for (const building of CITY_BUILDINGS) {
    assertFinitePoint(building);
    for (const value of [building.width, building.depth, building.height, building.occupancy, building.energy]) {
      assert.ok(Number.isFinite(value), `${building.id} 存在无效数值`);
    }
    assert.ok(building.width >= 20 && building.width <= 65);
    assert.ok(building.depth >= 20 && building.depth <= 65);
    assert.ok(building.height >= 30 && building.height <= 260);
    assert.ok(building.occupancy >= 0 && building.occupancy <= 100);
    assert.ok(building.energy >= 0);
    assert.ok(building.name.length > 0 && building.district.length > 0);
    for (const point of corners(building)) {
      assert.ok(Math.abs(point.x) <= 1200 && Math.abs(point.y) <= 1000, `${building.id} 超出城区范围`);
    }
  }
});

test("建筑占地矩形互不重叠", (): void => {
  for (let index = 0; index < CITY_BUILDINGS.length; index += 1) {
    const first = CITY_BUILDINGS[index];
    for (const second of CITY_BUILDINGS.slice(index + 1)) {
      const separated = Math.abs(first.x - second.x) >= (first.width + second.width) / 2
        || Math.abs(first.y - second.y) >= (first.depth + second.depth) / 2;
      assert.ok(separated, `${first.id} 与 ${second.id} 建筑占地重叠`);
    }
  }
});

test("建筑占地不会侵入河道或道路保留区域", (): void => {
  assert.ok(CITY_RIVER_POINTS.length >= 2);
  assert.ok(Number.isFinite(CITY_RIVER_WIDTH) && CITY_RIVER_WIDTH > 0);
  CITY_RIVER_POINTS.forEach(assertFinitePoint);
  const riverSegments = segments(CITY_RIVER_POINTS);
  const roadSegments = CITY_ROADS.flatMap((road: CityRoad): Segment[] => segments(road.points));
  assert.ok(roadSegments.length > 0);
  for (const building of CITY_BUILDINGS) {
    const riverDistance = Math.min(...riverSegments.map((line: Segment): number => rectangleDistance(building, line)));
    assert.ok(riverDistance >= CITY_RIVER_WIDTH / 2, `${building.id} 的占地侵入河道，距离 ${riverDistance.toFixed(2)} m`);
    const roadDistance = Math.min(...roadSegments.map((line: Segment): number => rectangleDistance(building, line)));
    assert.ok(roadDistance > 12, `${building.id} 距道路仅 ${roadDistance.toFixed(2)} m`);
  }
});

test("普通建筑不会侵入地标的预留范围", (): void => {
  assertFinitePoint(CITY_LANDMARK);
  for (const building of CITY_BUILDINGS) {
    const distance = rectangleDistance(building, [CITY_LANDMARK, CITY_LANDMARK]);
    assert.ok(distance >= 90, `${building.id} 侵入地标的 90 m 预留范围`);
  }
});

test("道路坐标有效且存在贯通河流两岸的桥梁", (): void => {
  assert.equal(new Set(CITY_ROADS.map((road: CityRoad): string => road.id)).size, CITY_ROADS.length);
  for (const road of CITY_ROADS) {
    assert.ok(["avenue", "street", "bridge"].includes(road.kind));
    assert.ok(road.points.length >= 2);
    road.points.forEach(assertFinitePoint);
  }
  const riverSegments = segments(CITY_RIVER_POINTS);
  const crossingBridge = CITY_ROADS.some((road: CityRoad): boolean => {
    if (road.kind !== "bridge") return false;
    const first = road.points[0];
    const last = road.points[road.points.length - 1];
    const outsideRiver = [first, last].every((point: Point): boolean =>
      Math.min(...riverSegments.map((line: Segment): number => pointDistance(point, line))) >= CITY_RIVER_WIDTH / 2);
    return outsideRiver && riverSegments.some((river: Segment): boolean =>
      cross(river[0], river[1], first) * cross(river[0], river[1], last) < 0
      && segments(road.points).some((line: Segment): boolean => intersects(line, river)));
  });
  assert.ok(crossingBridge, "应至少有一座桥梁穿过河道，且两端落在河岸外侧");
});
