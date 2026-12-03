import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { MAP_POINTS } from "../src/pages/map/mapPoints.ts";
import type { MapPoint } from "../src/pages/map/mapPoints.ts";

type Position = readonly [number, number, ...number[]];
type Ring = readonly Position[];
type Polygon = readonly Ring[];
interface Province { code: string; polygons: readonly Polygon[] }

function assertRecord(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), "GeoJSON 对象结构错误");
}

function isPosition(value: unknown): value is Position {
  return Array.isArray(value) && value.length >= 2
    && value.every((coordinate: unknown): boolean => typeof coordinate === "number" && Number.isFinite(coordinate));
}

function isRing(value: unknown): value is Ring {
  return Array.isArray(value) && value.length >= 4 && value.every(isPosition);
}

function isPolygon(value: unknown): value is Polygon {
  return Array.isArray(value) && value.length > 0 && value.every(isRing);
}

function readProvince(value: unknown): Province {
  assertRecord(value);
  const properties = value.properties;
  const geometry = value.geometry;
  assertRecord(properties);
  assertRecord(geometry);
  assert.ok(typeof properties.adcode === "number" || typeof properties.adcode === "string");
  const coordinates = geometry.coordinates;
  if (geometry.type === "Polygon") {
    assert.ok(isPolygon(coordinates), "Polygon 坐标结构错误");
    return { code: String(properties.adcode), polygons: [coordinates] };
  }
  assert.equal(geometry.type, "MultiPolygon", "省界应由 Polygon 或 MultiPolygon 表示");
  assert.ok(Array.isArray(coordinates) && coordinates.length > 0 && coordinates.every(isPolygon), "MultiPolygon 坐标结构错误");
  return { code: String(properties.adcode), polygons: coordinates };
}

function ringContains([x, y]: Position, ring: Ring): boolean {
  let inside = false;
  for (let current = 0, previous = ring.length - 1; current < ring.length; previous = current, current += 1) {
    const [x1, y1] = ring[previous];
    const [x2, y2] = ring[current];
    if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

function polygonContains(point: Position, polygon: Polygon): boolean {
  return ringContains(point, polygon[0]) && !polygon.slice(1).some((hole: Ring): boolean => ringContains(point, hole));
}

const china: unknown = JSON.parse(await readFile(new URL("../public/china.json", import.meta.url), "utf8"));
assertRecord(china);
assert.equal(china.type, "FeatureCollection");
assert.ok(Array.isArray(china.features));
const provinces = new Map(china.features.map((feature: unknown): readonly [string, Province] => {
  const province = readProvince(feature);
  return [province.code, province];
}));

test("地图提供十二个城市示例点且标识唯一", (): void => {
  assert.equal(MAP_POINTS.length, 12);
  assert.equal(new Set(MAP_POINTS.map((point: MapPoint): string => point.id)).size, MAP_POINTS.length);
  assert.equal(new Set(MAP_POINTS.map((point: MapPoint): string => point.city)).size, MAP_POINTS.length);
  for (const point of MAP_POINTS) {
    assert.ok(point.id.length > 0 && point.city.length > 0);
    assert.equal(point.name, `${point.city}示例点`);
  }
});

test("撒点坐标与模拟业务指标有效并包含正常和告警状态", (): void => {
  assert.deepEqual(new Set(MAP_POINTS.map((point: MapPoint): string => point.status)), new Set(["normal", "warning"]));
  for (const point of MAP_POINTS) {
    assert.ok(Number.isFinite(point.longitude) && point.longitude >= -180 && point.longitude <= 180);
    assert.ok(Number.isFinite(point.latitude) && point.latitude >= -90 && point.latitude <= 90);
    assert.ok(Number.isInteger(point.deviceCount) && point.deviceCount >= 0, `${point.city} 设备数必须为非负整数`);
    assert.match(point.description, /合成|模拟/, `${point.city} 必须明确说明演示数据来源`);
  }
});

test("每个城市点均位于其 provinceCode 对应的实际省界多边形内", (): void => {
  for (const point of MAP_POINTS) {
    const province = provinces.get(point.provinceCode);
    assert.ok(province, `${point.city} 的省级代码 ${point.provinceCode} 不存在`);
    const position: Position = [point.longitude, point.latitude];
    assert.ok(province.polygons.some((polygon: Polygon): boolean => polygonContains(position, polygon)), `${point.city} 坐标未落在省级代码 ${point.provinceCode} 的范围内`);
  }
});

test("省界判定包含外环并排除洞环，不把洞内点当作区域内点", (): void => {
  const polygon: Polygon = [
    [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
    [[3, 3], [7, 3], [7, 7], [3, 7], [3, 3]],
  ];
  assert.equal(polygonContains([1, 1], polygon), true);
  assert.equal(polygonContains([5, 5], polygon), false);
  assert.equal(polygonContains([12, 5], polygon), false);
  assert.equal(polygonContains([1, 1], polygon.map((ring: Ring): Ring => [...ring].reverse())), true);
});
