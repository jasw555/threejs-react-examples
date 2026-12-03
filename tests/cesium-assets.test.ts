import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

function assertRecord(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), "应为 JSON 对象");
}

function assertFiniteArray(value: unknown, length: number, name: string): asserts value is number[] {
  assert.ok(Array.isArray(value), `${name} 应为数组`);
  assert.equal(value.length, length, `${name} 元素数量错误`);
  assert.ok(value.every((component: unknown): boolean => typeof component === "number" && Number.isFinite(component)), `${name} 必须由有限数值组成`);
}

const tilesetUrl = new URL("../public/cesium-demo/tileset.json", import.meta.url);
const tileset: unknown = JSON.parse(await readFile(tilesetUrl, "utf8"));
assertRecord(tileset);
const root = tileset.root;
assertRecord(root);

test("3D Tiles 顶层误差允许根瓦片进入遍历，精确叶子保持零误差", (): void => {
  assert.equal(typeof tileset.geometricError, "number");
  assert.ok(typeof tileset.geometricError === "number" && Number.isFinite(tileset.geometricError));
  // 顶层为零会让 Cesium 在加载内容之前直接跳过整组建筑。
  assert.equal(root.geometricError, 0);
  assert.ok(tileset.geometricError > root.geometricError, "顶层误差必须大于精确叶子的零误差");
});

test("3D Tiles 内容指向存在且头部完整的本地 GLB 2.0 文件", async (): Promise<void> => {
  const content = root.content;
  assertRecord(content);
  assert.ok(typeof content.uri === "string" && content.uri.length > 0);
  const contentUrl = new URL(content.uri, tilesetUrl);
  assert.equal(contentUrl.protocol, "file:", "演示建筑必须使用本地资源");
  const bytes = await readFile(contentUrl);
  assert.ok(bytes.length >= 12, "GLB 必须包含完整的 12 字节头部");
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, "GLB 魔数错误");
  assert.equal(bytes.readUInt32LE(4), 2, "GLB 必须使用版本 2");
  assert.equal(bytes.readUInt32LE(8), bytes.length, "GLB 声明长度必须与文件实际长度一致");
});

test("地理变换与包围盒数值完整且半轴非零", (): void => {
  assertFiniteArray(root.transform, 16, "变换矩阵");
  const boundingVolume = root.boundingVolume;
  assertRecord(boundingVolume);
  assertFiniteArray(boundingVolume.box, 12, "定向包围盒");
  for (const offset of [3, 6, 9]) {
    assert.ok(Math.hypot(...boundingVolume.box.slice(offset, offset + 3)) > 0, "包围盒半轴不能为零");
  }
});
