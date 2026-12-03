import assert from "node:assert/strict";
import { test } from "node:test";
import { Vector3 } from "three";
import { createGalaxyData } from "../src/pages/three-examples/advanced/galaxyData.ts";
import { advanceCurveProgress, createFlightCurve } from "../src/pages/three-examples/advanced/curveMath.ts";
import { createMorphGeometry } from "../src/pages/three-examples/advanced/morphGeometry.ts";

test("星系粒子数量和缓冲区一致且同种子可复现", (): void => {
  const data = createGalaxyData(2000, 42);
  assert.equal(data.positions.length, 6000);
  assert.equal(data.colors.length, 6000);
  assert.deepEqual(data, createGalaxyData(2000, 42));
  assert.notDeepEqual(data.positions, createGalaxyData(2000, 43).positions);
});

test("星系坐标、颜色与预算保持在明确范围", (): void => {
  const data = createGalaxyData(30_000);
  for (let index = 0; index < data.positions.length; index += 3) {
    assert.ok(Math.hypot(data.positions[index], data.positions[index + 2]) < 6);
    assert.ok(Math.abs(data.positions[index + 1]) <= 0.15);
  }
  assert.ok(data.colors.every((value: number): boolean => Number.isFinite(value) && value >= 0 && value <= 1));
  for (const count of [0, -1, 1.5, 50_001, Number.NaN]) assert.throws((): void => { createGalaxyData(count); }, RangeError);
  assert.throws((): void => { createGalaxyData(1, Infinity); }, RangeError);
});

test("闭合曲线路径首尾一致且所有采样切线有效", (): void => {
  for (const shape of ["loop", "eight"]) {
    const curve = createFlightCurve(shape);
    assert.ok(curve.getLength() > 15);
    assert.ok(curve.getPointAt(0).distanceTo(curve.getPointAt(1)) < 1e-6);
    for (let index = 0; index <= 100; index += 1) {
      const point = curve.getPointAt(index / 100);
      const tangent = curve.getTangentAt(index / 100);
      assert.ok(point.toArray().every(Number.isFinite));
      assert.ok(Math.abs(tangent.length() - 1) < 1e-6);
      assert.ok(new Vector3(0, 1, 0).dot(tangent) >= -1.00001);
    }
  }
});

test("曲线运动使用弧长换算速度、跨越末端循环并限制长帧跳变", (): void => {
  assert.ok(Math.abs(advanceCurveProgress(0.2, 0.05, 4, 20) - 0.21) < 1e-12);
  assert.ok(Math.abs(advanceCurveProgress(0.99, 0.1, 4, 20) - 0.01) < 1e-12);
  assert.equal(advanceCurveProgress(0.2, 10, 4, 20), advanceCurveProgress(0.2, 0.1, 4, 20));
  assert.equal(advanceCurveProgress(0.2, 0.1, 0, 20), 0.2);
  assert.equal(advanceCurveProgress(0.2, 0.1, 4, 0), 0.2);
});

test("形态变形共享拓扑，两个位置和法线目标数量匹配且有效", (): void => {
  const geometry = createMorphGeometry();
  try {
    const count = geometry.getAttribute("position").count;
    assert.equal(geometry.morphAttributes.position.length, 2);
    assert.equal(geometry.morphAttributes.normal.length, 2);
    for (const attribute of [...geometry.morphAttributes.position, ...geometry.morphAttributes.normal]) {
      assert.equal(attribute.count, count);
      assert.ok(Array.from(attribute.array).every(Number.isFinite));
    }
    const cube = geometry.morphAttributes.position[0];
    for (let index = 0; index < count; index += 1) {
      const extent = Math.max(Math.abs(cube.getX(index)), Math.abs(cube.getY(index)), Math.abs(cube.getZ(index)));
      assert.ok(Math.abs(extent - 1.4) < 1e-6);
    }
    assert.equal(geometry.morphTargetsRelative, false);
    assert.ok((geometry.boundingSphere?.radius ?? 0) >= 1.8);
  } finally { geometry.dispose(); }
});

test("波纹变形保持球面重复极点和 UV 接缝连续", (): void => {
  const geometry = createMorphGeometry();
  try {
    const base = geometry.getAttribute("position");
    const target = geometry.morphAttributes.position[1];
    const coincident = new Map<string, Vector3>();
    for (let index = 0; index < base.count; index += 1) {
      const key = [base.getX(index), base.getY(index), base.getZ(index)].map((value): string => String(Math.round(value * 100_000))).join(",");
      const point = new Vector3().fromBufferAttribute(target, index);
      const existing = coincident.get(key);
      if (existing) assert.ok(existing.distanceTo(point) < 0.00001, `重复顶点 ${key} 不能在变形后裂开`);
      else coincident.set(key, point);
    }
  } finally { geometry.dispose(); }
});

test("变形包围球覆盖两个滑块同时启用及中间混合权重", (): void => {
  const geometry = createMorphGeometry();
  try {
    const base = geometry.getAttribute("position");
    const [cube, wave] = geometry.morphAttributes.position;
    const bounds = geometry.boundingSphere;
    assert.ok(bounds);
    // 两个滑块独立取 0～1，Three.js 会使用 base + w0 Δcube + w1 Δwave。
    // 只包住单个目标不足以保证二者同时为 1 时不会被错误视锥裁剪。
    for (const cubeWeight of [0, 0.5, 1]) for (const waveWeight of [0, 0.5, 1]) {
      for (let index = 0; index < base.count; index += 1) {
        const origin = new Vector3().fromBufferAttribute(base, index);
        const point = origin.clone()
          .addScaledVector(new Vector3().fromBufferAttribute(cube, index).sub(origin), cubeWeight)
          .addScaledVector(new Vector3().fromBufferAttribute(wave, index).sub(origin), waveWeight);
        assert.ok(point.distanceTo(bounds.center) <= bounds.radius + 0.00001);
      }
    }
  } finally { geometry.dispose(); }
});
