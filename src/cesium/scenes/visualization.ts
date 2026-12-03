import {
  CallbackProperty, Cartesian3, ClockRange, ClockStep, Color, ColorMaterialProperty, ConstantProperty, ConstantPositionProperty,
  JulianDate, Rectangle, SampledPositionProperty, Viewer, type Entity,
} from "cesium";
import { addCityLabels, DEMO_CITIES, viewChina } from "../sampleData.ts";
import type { ExampleSession } from "../types";
import { setupFlylines } from "./flylines.ts";
import { advanceFlylineTime } from "../flylineMath.ts";

/** 用真实采样时间驱动 Entity.position；保存时钟范围，避免会话退出后残留回放配置。 */
function setupFlight(viewer: Viewer, report: (message: string) => void): ExampleSession {
  const clock = viewer.clock;
  const original = { start: JulianDate.clone(clock.startTime), stop: JulianDate.clone(clock.stopTime), current: JulianDate.clone(clock.currentTime), range: clock.clockRange, step: clock.clockStep, multiplier: clock.multiplier, animate: clock.shouldAnimate, render: viewer.scene.requestRenderMode, tracked: viewer.trackedEntity };
  let disposed = false;
  const start = JulianDate.clone(viewer.clock.currentTime);
  const position = new SampledPositionProperty();
  const route = [DEMO_CITIES[0], DEMO_CITIES[1], DEMO_CITIES[2], DEMO_CITIES[3], DEMO_CITIES[4], DEMO_CITIES[0]];
  route.forEach((city, index: number): void => position.addSample(JulianDate.addSeconds(start, index * 12, new JulianDate()), Cartesian3.fromDegrees(city.longitude, city.latitude, 180_000)));
  viewer.clock.startTime = JulianDate.clone(start);
  viewer.clock.stopTime = JulianDate.addSeconds(start, 60, new JulianDate());
  viewer.clock.clockRange = ClockRange.LOOP_STOP;
  // 航程的 60 秒按真实耗时推进，不能继承外部 TICK_DEPENDENT 的“每帧一步”。
  viewer.clock.clockStep = ClockStep.SYSTEM_CLOCK_MULTIPLIER;
  viewer.clock.multiplier = 1;
  viewer.clock.shouldAnimate = true;
  viewer.scene.requestRenderMode = false;
  const aircraft = viewer.entities.add({ name: "模拟飞行器", position, point: { pixelSize: 14, color: Color.ORANGE, outlineWidth: 3, outlineColor: Color.WHITE }, path: { width: 3, leadTime: 0, trailTime: 60, material: Color.CYAN, resolution: 1 } });
  const guide = viewer.entities.add({ polyline: { positions: route.map((city): Cartesian3 => Cartesian3.fromDegrees(city.longitude, city.latitude, 180_000)), width: 1, material: Color.WHITE.withAlpha(0.3) } });
  const labels = addCityLabels(viewer);
  viewChina(viewer);
  return { actions: [
    { label: "暂停 / 继续", run: (): void => { if (disposed || viewer.isDestroyed()) return; clock.shouldAnimate = !clock.shouldAnimate; viewer.scene.requestRenderMode = clock.shouldAnimate ? false : original.render; viewer.scene.requestRender(); report(clock.shouldAnimate ? "演示航线正在回放。" : "回放已暂停。"); } },
    { label: "跟随 / 总览", run: (): void => { if (disposed || viewer.isDestroyed()) return; viewer.trackedEntity = viewer.trackedEntity ? undefined : aircraft; if (!viewer.trackedEntity) viewChina(viewer); } },
    { label: "从头播放", run: (): void => { if (disposed || viewer.isDestroyed()) return; clock.currentTime = JulianDate.clone(start); clock.shouldAnimate = true; viewer.scene.requestRenderMode = false; } },
  ], sliders: [{ id: "speed", label: "回放速度", min: 0.2, max: 5, step: 0.2, value: 1, unit: "×", onChange: (value: number): void => { if (!disposed && !viewer.isDestroyed()) clock.multiplier = value; } }], dispose: (): void => {
    if (disposed) return;
    disposed = true;
    if (viewer.isDestroyed()) return;
    viewer.trackedEntity = original.tracked;
    [aircraft, guide, ...labels].forEach((entity: Entity): void => { viewer.entities.remove(entity); });
    clock.startTime = original.start; clock.stopTime = original.stop; clock.currentTime = original.current;
    clock.clockRange = original.range; clock.multiplier = original.multiplier; clock.shouldAnimate = original.animate;
    // SYSTEM_CLOCK 的 setter 会重设当前系统时间、倍率和播放状态，因此最后恢复模式。
    clock.clockStep = original.step;
    viewer.scene.requestRenderMode = original.render;
    viewer.scene.requestRender();
  } };
}

function setupHeatmap(viewer: Viewer): ExampleSession {
  const cells = Array.from({ length: 225 }, (_, index: number) => {
    const x = index % 15;
    const y = Math.floor(index / 15);
    const value = Math.exp(-((x - 5) ** 2 + (y - 8) ** 2) / 22) * 0.85 + Math.exp(-((x - 11) ** 2 + (y - 4) ** 2) / 9) * 0.75;
    const entity = viewer.entities.add({ name: `模拟热度 ${(value * 100).toFixed(0)}`, rectangle: { coordinates: Rectangle.fromDegrees(110 + x * 0.18, 29 + y * 0.16, 110.17 + x * 0.18, 29.15 + y * 0.16), height: 0, extrudedHeight: value * 40_000, material: Color.fromHsl((1 - value) * 0.55, 0.9, 0.5, 0.8) } });
    return { value, entity };
  });
  viewer.camera.setView({ destination: Cartesian3.fromDegrees(111.4, 27.6, 400_000), orientation: { heading: 0, pitch: -0.9, roll: 0 } });
  return { sliders: [{ id: "threshold", label: "最低热度", min: 0, max: 100, step: 1, value: 0, onChange: (value: number): void => { for (const cell of cells) cell.entity.show = cell.value * 100 >= value; } }] };
}

function setupBars(viewer: Viewer): ExampleSession {
  const bars = DEMO_CITIES.map((city) => ({ city, entity: viewer.entities.add({ name: `${city.name} · 演示值 ${city.value}`, position: Cartesian3.fromDegrees(city.longitude, city.latitude, city.value * 2500), box: { dimensions: new Cartesian3(60_000, 60_000, city.value * 5000), material: Color.fromHsl(city.value / 200, 0.75, 0.55, 0.95) } }) }));
  addCityLabels(viewer);
  viewChina(viewer);
  return { sliders: [{ id: "scale", label: "柱高比例", min: 0.2, max: 2, step: 0.1, value: 1, unit: "×", onChange: (value: number): void => {
    for (const { city, entity } of bars) {
      entity.position = new ConstantPositionProperty(Cartesian3.fromDegrees(city.longitude, city.latitude, city.value * 2500 * value));
      if (entity.box) entity.box.dimensions = new ConstantProperty(new Cartesian3(60_000, 60_000, city.value * 5000 * value));
    }
  } }] };
}

function setupPulse(viewer: Viewer): ExampleSession {
  let speed = 1;
  let elapsed = 0;
  let previous = performance.now();
  let disposed = false;
  const entities: Entity[] = [];
  for (const [index, city] of DEMO_CITIES.entries()) {
    const phase = (): number => (elapsed / 3 + index * 0.17) % 1;
    const radius = new CallbackProperty((): number => 5000 + phase() * 180_000, false);
    entities.push(viewer.entities.add({ position: Cartesian3.fromDegrees(city.longitude, city.latitude), ellipse: { semiMajorAxis: radius, semiMinorAxis: radius, height: 2000, material: new ColorMaterialProperty(new CallbackProperty((): Color => Color.CYAN.withAlpha((1 - phase()) * 0.65), false)) } }));
  }
  entities.push(...addCityLabels(viewer));
  viewChina(viewer);
  // 只把新一帧的时间乘以速度，调速不再重新缩放全部历史时间而导致圆环跳变。
  // 自己请求动画帧，不修改太阳/轨迹共用的 Cesium Clock；后台恢复也限制大步长。
  const removeFrame = viewer.scene.preUpdate.addEventListener((): void => {
    if (disposed || viewer.isDestroyed()) return;
    const now = performance.now();
    elapsed = advanceFlylineTime(elapsed, (now - previous) / 1000, speed, false);
    previous = now;
    viewer.scene.requestRender();
  });
  return { sliders: [{ id: "speed", label: "扩散速度", min: 0.2, max: 3, step: 0.1, value: 1, unit: "×", onChange: (value: number): void => { if (!disposed) speed = value; } }], dispose: (): void => {
    if (disposed) return;
    disposed = true;
    removeFrame();
    if (!viewer.isDestroyed()) {
      entities.forEach((entity: Entity): void => { viewer.entities.remove(entity); });
      viewer.scene.requestRender();
    }
  } };
}

/** 各可视化仅改变演示属性；带动画的分支单独管理时钟或监听器的所有权。 */
export function setupVisualization(id: string, viewer: Viewer, report: (message: string) => void): ExampleSession {
  if (id === "flylines") return setupFlylines(viewer, report);
  if (id === "flight") return setupFlight(viewer, report);
  if (id === "heatmap") return setupHeatmap(viewer);
  if (id === "bars") return setupBars(viewer);
  return setupPulse(viewer);
}
