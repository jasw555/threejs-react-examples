import assert from "node:assert/strict";
import { test } from "node:test";
import { ADVANCED_EXPERIMENT_IDS, BASIC_EXPERIMENT_IDS, EXTENDED_EXPERIMENT_IDS, THREE_EXAMPLES, getThreeExample } from "../src/three/examples.ts";
import { CESIUM_EXAMPLES, getCesiumExample } from "../src/cesium/examples.ts";
import { ANALYSIS_EXAMPLE_IDS, DATA_EXAMPLE_IDS } from "../src/cesium/sceneGroups.ts";

const LEGACY_THREE_IDS = ["orbit-controls", "map", "panorama", "vr-house", "postprocessing", "instancing", "physics", "shader"];
const LEGACY_CESIUM_IDS = [
  "globe", "imagery", "grid", "terrain", "geojson", "tiles3d", "points", "polylines", "polygons", "volumes", "model", "camera", "scene-mode",
  "picking", "split", "flylines", "digital-twin", "flight", "heatmap", "bars", "pulse", "distance", "area", "clipping", "flooding", "drawing",
];

function sorted(values: readonly string[]): string[] { return [...values].sort(); }

test("双引擎目录数量正确且标识、最终路径唯一", (): void => {
  assert.equal(THREE_EXAMPLES.length, 31);
  assert.equal(CESIUM_EXAMPLES.length, 50);
  assert.equal(new Set(THREE_EXAMPLES.map((example) => example.id)).size, 31);
  assert.equal(new Set(CESIUM_EXAMPLES.map((example) => example.id)).size, 50);
  const paths = [...THREE_EXAMPLES.map((example) => example.path), ...CESIUM_EXAMPLES.map((example) => `/cesium/${example.id}`)];
  assert.equal(new Set(paths).size, 81);
  for (const example of [...THREE_EXAMPLES, ...CESIUM_EXAMPLES]) {
    assert.match(example.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(example.name.trim() && example.description.trim() && example.category.trim());
    assert.ok(example.tags.length > 0 && example.tags.every((tag: string): boolean => tag.trim().length > 0));
  }
});

test("原有八个 Three.js 路径与二十六个 Cesium 示例保持可查", (): void => {
  for (const id of LEGACY_THREE_IDS) assert.equal(getThreeExample(id)?.path, `/${id}`);
  for (const id of LEGACY_CESIUM_IDS) assert.equal(getCesiumExample(id)?.id, id);
  assert.equal(getThreeExample(undefined), undefined);
  assert.equal(getCesiumExample(undefined), undefined);
  assert.equal(getThreeExample("missing-example"), undefined);
  assert.equal(getCesiumExample("missing-example"), undefined);
});

test("三个 Three.js 分派组互不重叠且完整覆盖二十三个新示例", (): void => {
  assert.equal(BASIC_EXPERIMENT_IDS.length, 6);
  assert.equal(ADVANCED_EXPERIMENT_IDS.length, 11);
  assert.equal(EXTENDED_EXPERIMENT_IDS.length, 6);
  // 参数路由先按分组判断入口；看房元数据与扩展组必须同时注册，才能进入懒加载页面。
  assert.ok(EXTENDED_EXPERIMENT_IDS.includes("house-tour"));
  const assigned = [...BASIC_EXPERIMENT_IDS, ...ADVANCED_EXPERIMENT_IDS, ...EXTENDED_EXPERIMENT_IDS];
  assert.equal(assigned.length, 23);
  assert.equal(new Set(assigned).size, 23);
  const added = THREE_EXAMPLES.filter((example) => !LEGACY_THREE_IDS.includes(example.id));
  assert.deepEqual(sorted(assigned), sorted(added.map((example) => example.id)));
  for (const example of added) assert.equal(example.path, `/three/${example.id}`);
});

test("两个 Cesium 分派组互不重叠且完整覆盖二十四个新示例", (): void => {
  assert.equal(DATA_EXAMPLE_IDS.length, 12);
  assert.equal(ANALYSIS_EXAMPLE_IDS.length, 12);
  const assigned = [...DATA_EXAMPLE_IDS, ...ANALYSIS_EXAMPLE_IDS];
  assert.equal(new Set(assigned).size, 24);
  const added = CESIUM_EXAMPLES.filter((example) => !LEGACY_CESIUM_IDS.includes(example.id));
  assert.deepEqual(sorted(assigned), sorted(added.map((example) => example.id)));
  for (const id of assigned) assert.ok(!LEGACY_CESIUM_IDS.includes(id));
});
