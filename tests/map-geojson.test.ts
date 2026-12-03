import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parseGeoJson } from "../src/pages/map/mapGeoJson.ts";

const OUTER = [[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]];
const HOLE = [[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]];

function polygonCollection(coordinates: unknown): unknown {
  return { type: "FeatureCollection", features: [{ type: "Feature", properties: { name: "测试区域" }, geometry: { type: "Polygon", coordinates } }] };
}

test("地图解析拒绝非法外环，不把后面的孔洞提升为实体区域", (): void => {
  for (const outer of [[], [[0, 0], [1, 1]], [[0, 0], [NaN, 1], [1, 2], [0, 0]]]) {
    assert.equal(parseGeoJson(polygonCollection([outer, HOLE])), null);
  }
});

test("地图解析拒绝非有限、越界坐标和退化环，不静默连通缺失顶点", (): void => {
  for (const invalid of [[Infinity, 1], [181, 1], [1, 91], ["2", 1]]) {
    assert.equal(parseGeoJson(polygonCollection([[[0, 0], [5, 0], invalid, [5, 5], [0, 5], [0, 0]]])), null);
  }
  for (const ring of [[[1, 1], [1, 1], [1, 1], [1, 1]], [[0, 0], [1, 1], [2, 2], [0, 0]]]) {
    assert.equal(parseGeoJson(polygonCollection([ring])), null);
  }
});

test("有效外环与孔洞顺序保持不变，并剔除重复闭合末点", (): void => {
  const result = parseGeoJson(polygonCollection([OUTER, HOLE]));
  assert.ok(result);
  assert.deepEqual(result.features[0].geometry.coordinates, [OUTER.slice(0, -1), HOLE.slice(0, -1)]);
  assert.equal(OUTER.length, 5, "解析不能修改调用方坐标");
  assert.equal(parseGeoJson(polygonCollection([])), null, "空几何应进入加载错误，而非一直显示解析中");
  assert.equal(parseGeoJson(polygonCollection([OUTER, [[1, 1], [2, 2]]])), null, "坏孔洞不能静默丢弃，否则原本空洞会被填成实体");
});

test("实际省界经过页面解析器后保留全部有效要素与地理边界", async (): Promise<void> => {
  const source: unknown = JSON.parse(await readFile(new URL("../public/china.json", import.meta.url), "utf8"));
  const parsed = parseGeoJson(source);
  assert.ok(parsed);
  assert.equal(parsed.features.length, 35);
  for (const feature of parsed.features) {
    assert.ok(feature.geometry.coordinates.length > 0);
  }
});

test("MultiPolygon 保留有效部分，空要素不进入模型列表", (): void => {
  const parsed = parseGeoJson({ type: "FeatureCollection", features: [
    { type: "Feature", properties: { name: "空区域" }, geometry: { type: "MultiPolygon", coordinates: [] } },
    { type: "Feature", properties: { name: "多岛区域" }, geometry: { type: "MultiPolygon", coordinates: [[OUTER, HOLE], [[], HOLE], [HOLE]] } },
  ] });
  assert.ok(parsed);
  assert.equal(parsed.features.length, 1);
  assert.equal(parsed.features[0].properties.name, "多岛区域");
  assert.deepEqual(parsed.features[0].geometry.coordinates, [[OUTER.slice(0, -1), HOLE.slice(0, -1)], [HOLE.slice(0, -1)]]);
});
