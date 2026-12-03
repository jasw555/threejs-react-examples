import { test } from "node:test";
import assert from "node:assert/strict";
import { formatControlValue } from "../src/pages/three-examples/controlMath.ts";
import { pickedInstance } from "../src/pages/three-examples/advanced/pickingMath.ts";

test("滑块数值保留步长所需精度，微小粒子尺寸不会显示成相邻档位", (): void => {
  assert.equal(formatControlValue(0.035, 0.005), "0.035");
  assert.equal(formatControlValue(0.04, 0.005), "0.04");
  assert.equal(formatControlValue(0.15, 0.05), "0.15");
  assert.equal(formatControlValue(0.1 + 0.2, 0.1), "0.3");
  assert.equal(formatControlValue(2000, 1000), "2000");
  assert.equal(formatControlValue(0.0000003, 1e-7), "3e-7");
  assert.equal(formatControlValue(-0.005, 0.005), "-0.005");
});

test("实例拾取接受零编号和轻微抖动，拒绝镜头拖动或失效编号", (): void => {
  assert.equal(pickedInstance(0, 0, 2000), 0);
  assert.equal(pickedInstance(3, 1999, 2000), 1999);
  assert.equal(pickedInstance(40, 12, 2000), null);
  assert.equal(pickedInstance(3.01, 12, 2000), null);
  for (const index of [undefined, -1, 2000, 0.5, Number.NaN]) assert.equal(pickedInstance(0, index, 2000), null);
  assert.equal(pickedInstance(Number.NaN, 1, 2000), null);
});
