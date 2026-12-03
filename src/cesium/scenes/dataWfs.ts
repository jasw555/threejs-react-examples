import { Color, ColorMaterialProperty, GeoJsonDataSource, Rectangle } from "cesium";
import type { Viewer } from "cesium";
import { createDataRequestGuard } from "../dataRequests";
import type { ExampleSession } from "../types";

// GeoSolutions 官方公开 GeoServer 示例，2026-09-09 核实 GetFeature 与 Origin 跨域响应。
const WFS_URL = "https://gs-main.geosolutionsgroup.com/geoserver/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=topp:states&outputFormat=application/json&srsName=EPSG:4326&count=50";

function isFeatureCollection(value: unknown): value is Record<string, unknown> & { features: unknown[] } {
  return typeof value === "object" && value !== null && "type" in value && value.type === "FeatureCollection"
    && "features" in value && Array.isArray(value.features);
}

/** 将 WFS 返回的未知 JSON 验证后交给 Cesium；取消同时覆盖下载、解析和入集合阶段。 */
export function setupWfsData(viewer: Viewer, report: (message: string) => void): ExampleSession {
  let disposed = false;
  let opacity = 0.65;
  let source: GeoJsonDataSource | undefined;
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const requests = createDataRequestGuard(active);
  const removeSource = (): void => {
    if (source && !viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    source = undefined;
  };
  const applyOpacity = (target: GeoJsonDataSource): void => {
    for (const entity of target.entities.values) {
      if (entity.polygon) entity.polygon.material = new ColorMaterialProperty(Color.AQUAMARINE.withAlpha(opacity));
    }
  };
  const load = async (): Promise<void> => {
    const request = requests.begin();
    if (!request) return;
    report("正在请求 WFS 州界数据…");
    try {
      const response = await fetch(WFS_URL, { signal: request.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json: unknown = await response.json();
      if (!request.isCurrent()) return;
      if (!isFeatureCollection(json) || json.features.length === 0) throw new Error("服务没有返回有效的 GeoJSON 要素集合");
      const loaded = await GeoJsonDataSource.load(json, { fill: Color.AQUAMARINE.withAlpha(opacity), stroke: Color.WHITE, strokeWidth: 1 });
      if (!request.isCurrent()) return;
      // 解析期间用户仍可调节滑块，入场前应用最新透明度，避免恢复为请求开始时的旧值。
      applyOpacity(loaded);
      removeSource();
      await viewer.dataSources.add(loaded);
      // DataSourceCollection.add 本身也异步；取消时只移除此请求的对象，不能误删新请求。
      if (!request.isCurrent()) {
        if (!viewer.isDestroyed()) viewer.dataSources.remove(loaded, true);
        return;
      }
      source = loaded;
      viewer.camera.setView({ destination: Rectangle.fromDegrees(-127, 23, -65, 51) });
      report(`已从 GeoSolutions 加载 ${json.features.length} 个美国州界要素（topp:states）。`);
    } catch (error: unknown) {
      if (request.isCurrent()) {
        removeSource();
        report(`WFS 加载失败，本地地球仍可使用：${error instanceof Error ? error.message : "网络不可用"}`);
        viewer.scene.requestRender();
      }
    } finally { request.finish(); }
  };
  report("点击加载按钮，从 GeoSolutions 获取美国州界。");
  return {
    actions: [
      { label: "加载公开 WFS", run: (): void => { void load(); } },
      { label: "移除在线要素", run: (): void => {
        if (!active()) return;
        requests.cancel();
        removeSource();
        viewer.scene.requestRender();
        report("已移除 WFS 要素，保留本地地球。");
      } },
      { label: "查看首条属性", run: (): void => {
        if (!active()) return;
        const entity = source?.entities.values[0];
        const properties: unknown = entity?.properties?.getValue(viewer.clock.currentTime);
        if (typeof properties === "object" && properties !== null && "STATE_NAME" in properties && typeof properties.STATE_NAME === "string") {
          viewer.selectedEntity = entity;
          report(`第一个州为 ${properties.STATE_NAME}。`);
        } else report("请先加载州界数据。");
      } },
    ],
    sliders: [{ id: "wfs-opacity", label: "要素透明度", min: 0.1, max: 1, step: 0.05, value: opacity, onChange: (value: number): void => {
      opacity = value;
      if (!active() || !source) return;
      applyOpacity(source);
      viewer.scene.requestRender();
    } }],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      requests.dispose();
      removeSource();
    },
  };
}
