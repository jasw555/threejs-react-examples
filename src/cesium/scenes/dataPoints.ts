import {
  BlendOption, Cartesian3, Color, CustomDataSource, EntityCluster, PinBuilder, PointPrimitiveCollection, VerticalOrigin,
} from "cesium";
import type { Entity, Viewer } from "cesium";
import { createSamplePoints } from "../dataSamples";
import type { SamplePoint } from "../dataSamples";
import type { ExampleSession } from "../types";

/**
 * EntityCluster 按屏幕像素距离聚合，缩放相机会重新计算分组，不预先合并原始地理点位。
 * 数字图钉按实际数量缓存 Canvas；场景退出时同时移除聚合回调，避免保留纹理引用。
 */
export async function setupClustering(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  const samples = createSamplePoints(360, true);
  const source = new CustomDataSource("360 个合成站点");
  source.clustering = new EntityCluster({ enabled: true, pixelRange: 45, minimumClusterSize: 3, clusterPoints: true });
  const pins = new PinBuilder();
  const pinCache = new Map<number, HTMLCanvasElement>();
  let disposed = false;
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const removeClusterListener = source.clustering.clusterEvent.addEventListener((entities: Entity[], cluster: Parameters<EntityCluster.newClusterCallback>[1]): void => {
    if (!active()) return;
    let pin = pinCache.get(entities.length);
    if (!pin) {
      pin = pins.fromText(String(entities.length), entities.length >= 50 ? Color.DARKORANGE : Color.DARKCYAN, 48);
      pinCache.set(entities.length, pin);
    }
    cluster.label.show = false;
    cluster.point.show = false;
    cluster.billboard.show = true;
    cluster.billboard.setImage(`cluster-${entities.length}`, pin);
    cluster.billboard.verticalOrigin = VerticalOrigin.BOTTOM;
  });
  // 批量修改结束后只发一次 collectionChanged，避免为 360 次 add 逐项刷新可视化器。
  source.entities.suspendEvents();
  for (const sample of samples) source.entities.add({
    id: sample.id, name: `合成站点 ${sample.id.slice(7)}`,
    position: Cartesian3.fromDegrees(sample.longitude, sample.latitude, 150),
    point: { pixelSize: 7, color: Color.AQUAMARINE, outlineColor: Color.BLACK, outlineWidth: 1, disableDepthTestDistance: Infinity },
  });
  source.entities.resumeEvents();
  if (viewer.isDestroyed()) { removeClusterListener(); return {}; }
  await viewer.dataSources.add(source);
  if (viewer.isDestroyed()) { removeClusterListener(); return {}; }
  const overview = (): void => {
    if (active()) viewer.camera.setView({ destination: Cartesian3.fromDegrees(114.12, 30.51, 150_000) });
  };
  overview();
  report("360 个合成站点已载入；图钉数字为该聚合包含的真实点数，放大后自动拆分。");
  return {
    actions: [
      { label: "开启 / 关闭聚合", run: (): void => {
        if (!active()) return;
        source.clustering.enabled = !source.clustering.enabled;
        report(source.clustering.enabled ? "聚合已开启；数字图钉展示分组后的站点数量。" : "聚合已关闭，显示全部 360 个合成站点。");
        viewer.scene.requestRender();
      } },
      { label: "放大查看单点", run: (): void => { if (active()) viewer.camera.setView({ destination: Cartesian3.fromDegrees(113.9, 30.4, 18_000) }); } },
      { label: "站点总览", run: overview },
    ],
    sliders: [
      { id: "cluster-range", label: "聚合像素范围", min: 5, max: 120, step: 5, value: 45, unit: "px", onChange: (value: number): void => {
        if (active()) { source.clustering.pixelRange = value; viewer.scene.requestRender(); }
      } },
      { id: "cluster-minimum", label: "最少聚合点数", min: 2, max: 20, step: 1, value: 3, onChange: (value: number): void => {
        if (active()) { source.clustering.minimumClusterSize = value; viewer.scene.requestRender(); }
      } },
    ],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      removeClusterListener();
      pinCache.clear();
      if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    },
  };
}

/**
 * 大批量静态点用 PointPrimitiveCollection 绘制，省去逐实体属性系统的开销。
 * 只有数量变化重建集合；颜色、尺寸变化直接修改已有 primitive，保留点位与标识。
 */
export function setupPointPrimitives(viewer: Viewer, report: (message: string) => void): ExampleSession {
  const points = new PointPrimitiveCollection({ blendOption: BlendOption.OPAQUE });
  viewer.scene.primitives.add(points);
  let disposed = false;
  let count = 10_000;
  let pixelSize = 3;
  let classified = true;
  let samples: SamplePoint[] = [];
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const colorFor = (value: number): Color => classified ? Color.fromHsl(0.58 - value * 0.0054, 0.85, 0.56, 1) : Color.AQUAMARINE;
  const rebuild = (): void => {
    if (!active()) return;
    points.removeAll();
    samples = createSamplePoints(count, false);
    for (const sample of samples) points.add({
      id: sample.id, position: Cartesian3.fromDegrees(sample.longitude, sample.latitude, 3000),
      pixelSize, color: colorFor(sample.value),
    });
    viewer.scene.requestRender();
    report(`已批量绘制 ${count.toLocaleString()} 个合成点。${classified ? "蓝→黄→红表示模拟强度由低到高。" : "当前为统一颜色。"}`);
  };
  const overview = (): void => { if (active()) viewer.camera.setView({ destination: Cartesian3.fromDegrees(112, 29.5, 800_000) }); };
  rebuild();
  overview();
  return {
    actions: [
      { label: "属性着色 / 单色", run: (): void => {
        if (!active()) return;
        classified = !classified;
        for (let index = 0; index < samples.length; index += 1) points.get(index).color = colorFor(samples[index].value);
        report(classified ? "颜色按合成强度属性渐变，红色代表较高数值。" : "所有点使用统一青绿色。点位与数量保持不变。");
        viewer.scene.requestRender();
      } },
      { label: "批量点总览", run: overview },
    ],
    sliders: [
      { id: "primitive-count", label: "批量点数量", min: 1000, max: 30_000, step: 1000, value: count, onChange: (value: number): void => { count = value; rebuild(); } },
      { id: "primitive-size", label: "点尺寸", min: 1, max: 8, step: 0.5, value: pixelSize, unit: "px", onChange: (value: number): void => {
        if (!active()) return;
        pixelSize = value;
        for (let index = 0; index < points.length; index += 1) points.get(index).pixelSize = value;
        viewer.scene.requestRender();
      } },
    ],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      samples = [];
      // PrimitiveCollection 默认拥有子项；remove 会销毁点集合的 GPU 缓冲，无需再手动 destroy。
      if (!viewer.isDestroyed()) viewer.scene.primitives.remove(points);
    },
  };
}
