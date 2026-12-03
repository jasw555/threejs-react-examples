import {
  Cartesian3, ClockRange, ConstantProperty, CzmlDataSource, HeadingPitchRange, JulianDate, KmlDataSource, Matrix4,
} from "cesium";
import type { Viewer } from "cesium";
import { preserveDataClock } from "../dataClock";
import { createCzmlSample, CZML_START, CZML_STOP } from "../dataSamples";
import type { ExampleSession } from "../types";

/** lookAt 建立局部参考系后立即解除锁定，保留视角而允许用户继续自由旋转。 */
function focusArea(viewer: Viewer): void {
  viewer.camera.lookAt(Cartesian3.fromDegrees(114.2, 30.55, 12_000), new HeadingPitchRange(0.3, -0.65, 190_000));
  viewer.camera.lookAtTransform(Matrix4.IDENTITY);
  viewer.scene.requestRender();
}

/** 使用真实 CZML 文档时钟驱动插值轨迹，退出时归还 Viewer 的时钟及实体跟随状态。 */
export async function setupCzmlData(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  const source = await CzmlDataSource.load(createCzmlSample());
  if (viewer.isDestroyed()) return {};
  // Viewer 默认自动跟踪新数据源时钟，所以快照必须在 add 之前保存。
  const restoreClock = preserveDataClock(viewer.clock);
  const originalClockSource = viewer.clockTrackedDataSource;
  const originalTrackedEntity = viewer.trackedEntity;
  const originalRenderMode = viewer.scene.requestRenderMode;
  await viewer.dataSources.add(source);
  if (viewer.isDestroyed()) return {};
  let disposed = false;
  const start = JulianDate.fromIso8601(CZML_START);
  viewer.clock.startTime = JulianDate.clone(start);
  viewer.clock.stopTime = JulianDate.fromIso8601(CZML_STOP);
  viewer.clock.currentTime = JulianDate.clone(start);
  viewer.clock.clockRange = ClockRange.LOOP_STOP;
  viewer.clock.multiplier = 1;
  viewer.clock.shouldAnimate = true;
  viewer.scene.requestRenderMode = false;
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  focusArea(viewer);
  report(`已通过 CzmlDataSource 加载 ${source.entities.values.length} 条合成巡检轨迹；CZML 时钟周期为 120 秒。`);
  return {
    actions: [
      { label: "暂停 / 继续", run: (): void => {
        if (!active()) return;
        viewer.clock.shouldAnimate = !viewer.clock.shouldAnimate;
        // 暂停后恢复按需渲染，避免静止轨迹仍持续占用 GPU；相机操作会自行请求下一帧。
        viewer.scene.requestRenderMode = viewer.clock.shouldAnimate ? false : originalRenderMode;
        viewer.scene.requestRender();
        report(viewer.clock.shouldAnimate ? "CZML 合成轨迹正在回放。" : "CZML 时钟已暂停，仍可拖动视角或跳转时间。");
      } },
      { label: "跟随 / 总览", run: (): void => {
        if (!active()) return;
        viewer.trackedEntity = viewer.trackedEntity ? undefined : source.entities.getById("vehicle-0");
        if (!viewer.trackedEntity) focusArea(viewer);
      } },
      { label: "重新回放", run: (): void => {
        if (!active()) return;
        viewer.clock.currentTime = JulianDate.clone(start);
        viewer.clock.shouldAnimate = true;
        viewer.scene.requestRenderMode = false;
      } },
    ],
    sliders: [
      { id: "czml-speed", label: "时钟倍率", min: 0.2, max: 5, step: 0.2, value: 1, unit: "×", onChange: (value: number): void => { if (active()) viewer.clock.multiplier = value; } },
      { id: "czml-seek", label: "跳转到第几秒", min: 0, max: 119, step: 1, value: 0, unit: "s", onChange: (value: number): void => {
        if (active()) {
          viewer.clock.currentTime = JulianDate.addSeconds(start, value, new JulianDate());
          viewer.scene.requestRender();
        }
      } },
    ],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      if (viewer.isDestroyed()) return;
      if (!viewer.trackedEntity || source.entities.contains(viewer.trackedEntity)) viewer.trackedEntity = originalTrackedEntity;
      viewer.dataSources.remove(source, true);
      // 移除数据源也可能触发自动时钟切换，应在集合清理后恢复原时钟来源和完整配置。
      viewer.clockTrackedDataSource = originalClockSource;
      restoreClock();
      viewer.scene.requestRenderMode = originalRenderMode;
      viewer.scene.requestRender();
    },
  };
}

// KML 颜色顺序是 aabbggrr；高度单位为米，absolute 避免坐标中的高程被默认贴地模式忽略。
const KML_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>合成 KML 示范数据</name>
<Style id="route"><LineStyle><color>ff5acbff</color><width>5</width></LineStyle></Style>
<Style id="zone"><LineStyle><color>fff0fff0</color><width>2</width></LineStyle><PolyStyle><color>aa83d759</color></PolyStyle></Style>
<Placemark id="station"><name>模拟观测站</name><description>本地合成点位，仅用于 KML 加载示例。</description>
<Point><altitudeMode>absolute</altitudeMode><coordinates>114.2,30.55,28000</coordinates></Point></Placemark>
<Placemark id="route"><name>合成巡检路线</name><styleUrl>#route</styleUrl><LineString><altitudeMode>absolute</altitudeMode>
<coordinates>113.8,30.3,18000 114.0,30.7,25000 114.45,30.8,18000 114.65,30.35,18000</coordinates></LineString></Placemark>
<Placemark id="zone"><name>合成作业范围</name><styleUrl>#zone</styleUrl><Polygon><extrude>1</extrude><altitudeMode>absolute</altitudeMode>
<outerBoundaryIs><LinearRing><coordinates>114.0,30.25,10000 114.4,30.25,10000 114.4,30.5,10000 114.0,30.5,10000 114.0,30.25,10000</coordinates></LinearRing></outerBoundaryIs>
</Polygon></Placemark></Document></kml>`;

/** 本地 Blob 不依赖远程 KML；解析失败或取消时销毁 KML 持有的 ScreenOverlay 等非实体资源。 */
export async function setupKmlData(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  const source = new KmlDataSource({ camera: viewer.camera, canvas: viewer.canvas, credit: "本地合成 KML 示例" });
  try {
    await source.load(new Blob([KML_SAMPLE], { type: "application/vnd.google-earth.kml+xml" }));
  } catch (error: unknown) {
    source.destroy();
    if (viewer.isDestroyed()) return {};
    throw new Error(`KML 解析失败：${error instanceof Error ? error.message : "无法解析数据"}`);
  }
  if (viewer.isDestroyed()) { source.destroy(); return {}; }
  await viewer.dataSources.add(source);
  // 集合在 await 期间 removeAll 时会跳过 pending add，未入集合的 KML 仍需自行清理。
  // 当前 KmlDataSource.destroy 仅清空 ScreenOverlay，允许重复调用，也不提供 isDestroyed。
  if (viewer.isDestroyed()) { source.destroy(); return {}; }
  let disposed = false;
  let labelsVisible = true;
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  focusArea(viewer);
  report("已从内存 Blob 解析 KML：合成观测站、巡检线和作业面；无外部数据请求。");
  return {
    actions: [
      { label: "显示 / 隐藏 KML", run: (): void => { if (active()) { source.show = !source.show; viewer.scene.requestRender(); } } },
      { label: "显示 / 隐藏名称", run: (): void => {
        if (!active()) return;
        labelsVisible = !labelsVisible;
        for (const entity of source.entities.values) if (entity.label) entity.label.show = new ConstantProperty(labelsVisible);
        viewer.scene.requestRender();
      } },
      { label: "定位 KML 数据", run: (): void => { if (active()) focusArea(viewer); } },
    ],
    sliders: [{ id: "kml-line-width", label: "路线宽度", min: 1, max: 12, step: 1, value: 5, unit: "px", onChange: (value: number): void => {
      if (!active()) return;
      for (const entity of source.entities.values) if (entity.polyline) entity.polyline.width = new ConstantProperty(value);
      viewer.scene.requestRender();
    } }],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    },
  };
}
