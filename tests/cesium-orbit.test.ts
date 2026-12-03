import assert from "node:assert/strict";
import { test } from "node:test";
import { Cartesian3, Cartographic, Ellipsoid } from "cesium";
import { demoOrbitState } from "../src/cesium/orbitMath.ts";

test("演示轨道保持地心半径，并满足圆轨道周期关系", (): void => {
  const state = demoOrbitState(2345, 700_000);
  const radius = Ellipsoid.WGS84.maximumRadius + 700_000;
  assert.ok(Math.abs(Cartesian3.magnitude(state.position) - radius) < 1e-6);
  assert.ok(Math.abs(state.period - 2 * Math.PI * Math.sqrt(radius ** 3 / 3.986004418e14)) < 1e-8);
  assert.ok(state.period > 5000 && state.period < 7000);
});

test("地面投影位于 WGS84 椭球表面", (): void => {
  for (const seconds of [0, 1000, 3000, 6000]) {
    const state = demoOrbitState(seconds);
    const ground = Cartographic.fromCartesian(state.ground);
    assert.ok(Math.abs(ground.height) < 0.001);
    assert.ok(Math.abs(ground.latitude) < 1);
  }
});

test("卫星连续运动，增加高度会延长周期", (): void => {
  const start = demoOrbitState(123);
  const next = demoOrbitState(123.01);
  const displacement = Cartesian3.distance(start.position, next.position);
  assert.ok(displacement > 50 && displacement < 100);
  assert.ok(demoOrbitState(0, 1_500_000).period > demoOrbitState(0, 400_000).period);
});

test("一个轨道周期后，地球自转使地面经度发生西移", (): void => {
  const start = demoOrbitState(0);
  const finish = demoOrbitState(start.period);
  const first = Cartographic.fromCartesian(start.ground);
  const last = Cartographic.fromCartesian(finish.ground);
  assert.ok(Math.abs((last.longitude - first.longitude) + start.period * 7.292115e-5) < 1e-8);
  assert.ok(Math.abs(last.latitude - first.latitude) < 1e-8);
});

test("轨道拒绝无效时间和地下高度，避免生成 NaN 坐标", (): void => {
  for (const seconds of [Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => demoOrbitState(seconds), RangeError);
  }
  for (const altitude of [-1, -6378138, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => demoOrbitState(0, altitude), RangeError);
  }
});

test("有限的巨大时间先约化相位，仍生成有效圆轨道", (): void => {
  for (const seconds of [-1e308, 1e308]) {
    const state = demoOrbitState(seconds);
    assert.ok(Number.isFinite(state.position.x));
    assert.ok(Number.isFinite(state.position.y));
    assert.ok(Number.isFinite(state.position.z));
    assert.ok(Math.abs(Cartesian3.magnitude(state.position) - Ellipsoid.WGS84.maximumRadius - 700_000) < 1e-6);
  }
});
