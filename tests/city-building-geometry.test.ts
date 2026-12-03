import assert from "node:assert/strict";
import { test } from "node:test";
import { ComponentDatatype, type Geometry } from "cesium";
import { createCityBuildingGeometry } from "../src/cesium/cityBuildingGeometry.ts";

function textureCoordinates(geometry: Geometry): Float32Array {
  const values: unknown = geometry.attributes.st?.values;
  assert.ok(values instanceof Float32Array);
  return values;
}

function faceRange(values: Float32Array, face: number, axis: number): [number, number] {
  const selected = Array.from({ length: 4 }, (_: unknown, index: number): number => values[face * 8 + index * 2 + axis]);
  return [Math.min(...selected), Math.max(...selected)];
}

test("建筑保留 TEXTURED 材质所需的法线和未压缩浮点 UV", (): void => {
  const geometry = createCityBuildingGeometry(30, 60, 120);
  const coordinates = textureCoordinates(geometry);
  assert.equal(coordinates.length, 48);
  assert.ok(geometry.attributes.normal);
  assert.equal(geometry.attributes.st?.componentDatatype, ComponentDatatype.FLOAT);
  assert.equal("compressedAttributes" in geometry.attributes, false);
  assert.ok(Math.max(...coordinates) > 1, "米制重复 UV 不能被限制在 0～1 范围");
});

test("屋顶和底面的全部顶点使用 t=-1 无窗格标识", (): void => {
  const coordinates = textureCoordinates(createCityBuildingGeometry(30, 60, 120));
  assert.deepEqual(faceRange(coordinates, 0, 1), [-1, -1]);
  assert.deepEqual(faceRange(coordinates, 1, 1), [-1, -1]);
});

test("正负 X 立面按深度和高度保持 6 m 窗格", (): void => {
  const coordinates = textureCoordinates(createCityBuildingGeometry(30, 60, 120));
  for (const face of [2, 3]) {
    assert.deepEqual(faceRange(coordinates, face, 0), [0, 10]);
    assert.deepEqual(faceRange(coordinates, face, 1), [0, 20]);
  }
});

test("正负 Y 立面按宽度和高度保持 6 m 窗格", (): void => {
  const coordinates = textureCoordinates(createCityBuildingGeometry(30, 60, 120));
  for (const face of [4, 5]) {
    assert.deepEqual(faceRange(coordinates, face, 0), [0, 5]);
    assert.deepEqual(faceRange(coordinates, face, 1), [0, 20]);
  }
});

test("盒体几何尺寸不受 UV 改写影响", (): void => {
  const geometry = createCityBuildingGeometry(30, 60, 120);
  assert.ok(geometry.boundingSphere);
  assert.ok(Math.abs(geometry.boundingSphere.radius - Math.hypot(30, 60, 120) / 2) < 1e-10);
});

test("拒绝零、负数和非有限建筑尺寸", (): void => {
  for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws((): Geometry => createCityBuildingGeometry(invalid, 60, 120), RangeError);
    assert.throws((): Geometry => createCityBuildingGeometry(30, invalid, 120), RangeError);
    assert.throws((): Geometry => createCityBuildingGeometry(30, 60, invalid), RangeError);
  }
});
