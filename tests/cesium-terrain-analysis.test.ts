import assert from "node:assert/strict";
import { test } from "node:test";
import { Cartographic, Math as CesiumMath } from "cesium";
import { assessSightline, createDemoTerrain, sampleDemoTerrain, syntheticTerrainHeight, terrainTransect } from "../src/cesium/terrainData.ts";

test("合成 DEM 在峰顶形成明确高差且返回有限高程", (): void => {
  const peak = syntheticTerrainHeight(111, 30);
  assert.ok(peak > 3200 && peak < 3400);
  assert.ok(syntheticTerrainHeight(110.7, 30) < 100);
  assert.equal(syntheticTerrainHeight(111, 30), peak);
});

test("sampleTerrain 实际读取合成瓦片，并保持输入坐标不变", async (): Promise<void> => {
  const provider = createDemoTerrain();
  const input = [Cartographic.fromDegrees(111, 30, -100), Cartographic.fromDegrees(110.82, 29.98, -100)];
  const sampled = await sampleDemoTerrain(provider, input);
  assert.equal(sampled.length, 2);
  assert.equal(input[0].height, -100);
  for (const position of sampled) {
    const expected = syntheticTerrainHeight(CesiumMath.toDegrees(position.longitude), CesiumMath.toDegrees(position.latitude));
    assert.ok(Math.abs(position.height - expected) < 2, `瓦片插值偏差过大：${position.height} / ${expected}`);
  }
});

test("声明可用的合成瓦片在粗细各级均可立即生成，支持直接细化", async (): Promise<void> => {
  const provider = createDemoTerrain();
  const center = Cartographic.fromDegrees(111, 30);
  for (const level of [0, 6, 12]) {
    const tile = provider.tilingScheme.positionToTileXY(center, level);
    assert.ok(tile);
    assert.equal(provider.getTileDataAvailable(tile.x, tile.y, level), true);
    const data = await provider.requestTileGeometry(tile.x, tile.y, level);
    assert.ok(data);
    const height = data.interpolateHeight(provider.tilingScheme.tileXYToRectangle(tile.x, tile.y, level), center.longitude, center.latitude);
    assert.ok(Number.isFinite(height));
  }
});

test("129 点剖面覆盖谷地和山峰，采样高程不是占位常量", async (): Promise<void> => {
  const sampled = await sampleDemoTerrain(createDemoTerrain(), terrainTransect());
  assert.equal(sampled.length, 129);
  const heights = sampled.map((position: Cartographic): number => position.height);
  assert.ok(Math.max(...heights) - Math.min(...heights) > 3000);
  assert.ok(Math.abs(heights[0] - heights[128]) < 100);
});

test("通视分析区分可见、遮挡和 2 m 插值容差", (): void => {
  assert.deepEqual(assessSightline([100, 110, 120, 130], [100, 20, 40, 130]), { firstBlocked: null, minimumClearance: 80 });
  assert.deepEqual(assessSightline([100, 110, 120, 130], [100, 200, 300, 130]), { firstBlocked: 1, minimumClearance: -180 });
  assert.equal(assessSightline([100, 110, 120], [100, 111, 120]).firstBlocked, null);
});

test("通视分析拒绝缺失或非有限采样", (): void => {
  assert.throws(() => assessSightline([1, 2], [1, 2]));
  assert.throws(() => assessSightline([1, 2, 3], [1, 2]));
  assert.throws(() => assessSightline([1, Number.NaN, 3], [1, 2, 3]));
});

test("剖面点数必须为至少二的整数，最小剖面保留两个端点", (): void => {
  for (const count of [0, 1, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws((): Cartographic[] => terrainTransect(count), RangeError);
  }
  const ends = terrainTransect(2);
  assert.equal(ends.length, 2);
  assert.ok(Math.abs(CesiumMath.toDegrees(ends[0].longitude) - 110.82) < 1e-9);
  assert.ok(Math.abs(CesiumMath.toDegrees(ends[1].longitude) - 111.18) < 1e-9);
});

test("通视容差必须为有限非负数，端点也必须是有效采样", (): void => {
  for (const tolerance of [-2, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => assessSightline([100, 101, 100], [100, 100, 100], tolerance), RangeError);
  }
  assert.throws(() => assessSightline([Number.NaN, 101, 100], [100, 100, 100]), RangeError);
  assert.throws(() => assessSightline([100, 101, 100], [100, 100, Number.POSITIVE_INFINITY]), RangeError);
  assert.equal(assessSightline([100, 98, 100], [100, 100, 100], 2).firstBlocked, null);
});
