import { test } from "node:test";
import assert from "node:assert/strict";
import { skinInfluence, groundCoordinate, advanceRotation } from "../src/pages/three-examples/extended/math.ts";

test("蒙皮在端点和骨骼接缝处保持连续、合法且归一", (): void => {
  for (const height of [-1, 0, 0.3, 0.99999, 1, 1.00001, 3.8, 4, 6]) {
    const { indices, weights } = skinInfluence(height);
    assert.equal(weights.reduce((sum, value) => sum + value, 0), 1);
    assert.ok(indices.every((index) => index >= 0 && index <= 4));
    assert.ok(weights.every((weight) => weight >= 0 && weight <= 1));
    const interpolated = indices.reduce((sum, index, at) => sum + index * weights[at], 0);
    assert.ok(Math.abs(interpolated - Math.max(0, Math.min(4, height))) < 1e-8);
  }
});
test("地面摆放吸附半米且限制边界，未吸附时保留坐标精度", (): void => {
  assert.equal(groundCoordinate(1.26, true), 1.5);
  assert.equal(groundCoordinate(-1.26, true), -1.5);
  assert.equal(groundCoordinate(1.26, false), 1.26);
  assert.equal(groundCoordinate(10, false), 4);
  assert.equal(groundCoordinate(-10, true), -4);
});

test("自动旋转保留暂停相位，恢复与调速仅影响后续帧，不跳回滑块角度", (): void => {
  let phase = 0;
  for (let frame = 0; frame < 120; frame += 1) phase = advanceRotation(phase, 1 / 60, 0.3, false);
  assert.equal(phase, 0, "未播放时不能累计页面驻留时间");
  for (let frame = 0; frame < 60; frame += 1) phase = advanceRotation(phase, 1 / 60, 0.3, true);
  assert.ok(Math.abs(phase - 0.3) < 1e-10);
  const paused = advanceRotation(phase, 8, 0.3, false);
  assert.equal(paused, phase, "暂停必须保留当前朝向");
  const resumed = advanceRotation(paused, 0.1, 0.6, true);
  assert.ok(Math.abs(resumed - 0.36) < 1e-10, "调速不能追溯重算已经完成的相位");
  assert.ok(Math.abs(advanceRotation(resumed, 20, 0.6, true) - 0.42) < 1e-10, "后台长帧限制为 0.1 秒");
  assert.ok(Math.abs(advanceRotation(Math.PI * 2 - 0.01, 0.1, 0.3, true) - 0.02) < 1e-10);
});
