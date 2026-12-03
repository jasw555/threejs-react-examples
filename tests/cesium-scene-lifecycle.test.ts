import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Clock, ClockStep, DataSourceCollection, EntityCollection, Event, GeoJsonDataSource, ImageryLayerCollection, JulianDate, OpenStreetMapImageryProvider, type Viewer } from "cesium";
import { setupLayers } from "../src/cesium/scenes/layers.ts";
import { setupVisualization } from "../src/cesium/scenes/visualization.ts";

/** 只替换 Viewer 的宿主外壳，实体、时钟、事件与数据源仍运行真实 Cesium 实现。 */
function createViewerHarness(): { viewer: Viewer; destroy: () => void; frames: Event; renders: () => number } {
  let destroyed = false;
  let renderCount = 0;
  const frames = new Event();
  const shell = {
    entities: new EntityCollection(), dataSources: new DataSourceCollection(), imageryLayers: new ImageryLayerCollection(), clock: new Clock({ shouldAnimate: false }),
    camera: { setView: (): void => { assert.equal(destroyed, false, "已销毁 Viewer 不应再执行定位"); } },
    scene: { preUpdate: frames, requestRenderMode: true, requestRender: (): void => { assert.equal(destroyed, false); renderCount += 1; } },
    trackedEntity: undefined,
    isDestroyed: (): boolean => destroyed,
  };
  // 测试不创建 WebGL 上下文；断言边界仅用于这个受控替身，不用于业务数据解析。
  return { viewer: shell as unknown as Viewer, destroy: (): void => { destroyed = true; }, frames, renders: (): number => renderCount };
}

test("GeoJSON 在加入数据源的微任务期间退出，不再访问已销毁相机", async (): Promise<void> => {
  const harness = createViewerHarness();
  const source = new GeoJsonDataSource();
  source.entities.add({ name: "late polygon" });
  const load = mock.method(GeoJsonDataSource, "load", async (): Promise<GeoJsonDataSource> => source);
  harness.viewer.dataSources.dataSourceAdded.addEventListener(harness.destroy);
  try {
    const session = await setupLayers("geojson", harness.viewer, (): void => {});
    assert.deepEqual(session, {});
    assert.equal(source.entities.values.length, 0);
  } finally { load.mock.restore(); harness.viewer.dataSources.destroy(); }
});

test("OSM 失败后的重试重建瓦片缓存，正常图层切换复用且保留滑块参数", async (): Promise<void> => {
  const harness = createViewerHarness();
  const layers = harness.viewer.imageryLayers;
  layers.addImageryProvider(new OpenStreetMapImageryProvider({ url: "https://tile.openstreetmap.org/" }));
  const session = await setupLayers("imagery", harness.viewer, (): void => {});
  try {
    const retry = session.actions?.find((action): boolean => action.label === "OpenStreetMap")?.run;
    assert.ok(retry);
    session.sliders?.find((slider): boolean => slider.id === "brightness")?.onChange(1.4);
    retry();
    const first = layers.get(1);
    const provider = first.imageryProvider;
    retry();
    assert.equal(layers.get(1), first, "无加载错误时，不重复创建在线图层");
    provider.errorEvent.raiseEvent({ message: "模拟瓦片网络失败" });
    assert.equal(first.show, false);
    retry();
    assert.notEqual(layers.get(1), first, "失败缓存必须随旧图层释放，重试不能只恢复 show");
    assert.equal(first.isDestroyed(), true);
    assert.equal(provider.errorEvent.numberOfListeners, 0);
    assert.equal(layers.length, 2);
    assert.equal(layers.get(1).brightness, 1.4);
    session.dispose?.(); session.dispose?.();
    assert.equal(layers.length, 1);
  } finally { session.dispose?.(); layers.destroy(); harness.viewer.dataSources.destroy(); }
});

test("扩散调速保留当前半径，仅改变后续增量；释放监听且保留外部实体", (): void => {
  const harness = createViewerHarness();
  const existing = harness.viewer.entities.add({ name: "external" });
  let now = 1000;
  const timer = mock.method(performance, "now", (): number => now);
  const session = setupVisualization("pulse", harness.viewer, (): void => {});
  try {
    const ellipse = harness.viewer.entities.values.find((entity): boolean => Boolean(entity.ellipse))?.ellipse;
    assert.ok(ellipse?.semiMajorAxis);
    for (let frame = 0; frame < 20; frame += 1) { now += 50; harness.frames.raiseEvent(); }
    const time = JulianDate.addSeconds(harness.viewer.clock.currentTime, 1, new JulianDate());
    const before: number = ellipse.semiMajorAxis.getValue(time);
    assert.ok(Math.abs(before - 65_000) < 1e-6);
    session.sliders?.[0].onChange(2);
    assert.equal(ellipse.semiMajorAxis.getValue(time), before);
    now += 50; harness.frames.raiseEvent();
    assert.ok(Math.abs(ellipse.semiMajorAxis.getValue(time) - before - 6000) < 1e-6);
    assert.equal(harness.viewer.clock.shouldAnimate, false);
    assert.ok(harness.renders() > 0);
    session.dispose?.(); session.dispose?.();
    assert.equal(harness.frames.numberOfListeners, 0);
    assert.deepEqual(harness.viewer.entities.values, [existing]);
  } finally { session.dispose?.(); timer.mock.restore(); harness.viewer.dataSources.destroy(); }
});

test("扩散会话晚于 Viewer 销毁后清理仍幂等，且不会留下帧监听", (): void => {
  const harness = createViewerHarness();
  const session = setupVisualization("pulse", harness.viewer, (): void => {});
  harness.destroy();
  assert.doesNotThrow((): void => { session.dispose?.(); session.dispose?.(); });
  assert.equal(harness.frames.numberOfListeners, 0);
  harness.viewer.dataSources.destroy();
});

test("轨迹回放初始化倍率一致，暂停恢复按需渲染，退出还原时钟", (): void => {
  const harness = createViewerHarness();
  harness.viewer.clock.multiplier = 3;
  harness.viewer.clock.clockStep = ClockStep.TICK_DEPENDENT;
  const start = JulianDate.clone(harness.viewer.clock.startTime);
  const current = JulianDate.clone(harness.viewer.clock.currentTime);
  const session = setupVisualization("flight", harness.viewer, (): void => {});
  assert.equal(harness.viewer.clock.multiplier, 1);
  assert.equal(harness.viewer.clock.clockStep, ClockStep.SYSTEM_CLOCK_MULTIPLIER);
  assert.equal(harness.viewer.scene.requestRenderMode, false);
  session.actions?.[0].run();
  assert.equal(harness.viewer.clock.shouldAnimate, false);
  assert.equal(harness.viewer.scene.requestRenderMode, true);
  session.dispose?.(); session.dispose?.();
  assert.equal(harness.viewer.clock.multiplier, 3);
  assert.equal(harness.viewer.clock.clockStep, ClockStep.TICK_DEPENDENT);
  assert.ok(JulianDate.equals(harness.viewer.clock.startTime, start));
  assert.ok(JulianDate.equals(harness.viewer.clock.currentTime, current));
  assert.equal(harness.viewer.entities.values.length, 0);
  harness.viewer.dataSources.destroy();
});

test("轨迹回放退出能够恢复系统时钟模式，重复清理不写已销毁 Viewer", (): void => {
  const harness = createViewerHarness();
  harness.viewer.clock.clockStep = ClockStep.SYSTEM_CLOCK;
  const session = setupVisualization("flight", harness.viewer, (): void => {});
  session.dispose?.();
  assert.equal(harness.viewer.clock.clockStep, ClockStep.SYSTEM_CLOCK);
  assert.equal(harness.viewer.clock.multiplier, 1);
  assert.equal(harness.viewer.clock.shouldAnimate, true);
  harness.destroy();
  assert.doesNotThrow((): void => { session.dispose?.(); });
  harness.viewer.dataSources.destroy();
});
