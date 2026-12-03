import { Color, ColorMaterialProperty, ConstantProperty, GeoJsonDataSource, Rectangle } from "cesium";
import type { Viewer } from "cesium";
import { classifySampleValue, createThematicCells, readSampleScore } from "../dataSamples";
import type { ThematicCell } from "../dataSamples";
import type { ExampleSession } from "../types";

/**
 * 将合成网格作为真实 GeoJSON 多边形载入，再从 Entity.properties 读取 score 进行分级。
 * 阈值修改只更新材质，不重新请求或解析几何体；未知属性跳过，避免把缺失数据划为低值。
 */
export async function setupThematicData(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  const data = { type: "FeatureCollection", features: createThematicCells().map((cell: ThematicCell) => ({
    type: "Feature", id: cell.id, properties: { name: `合成分区 ${cell.id.slice(7)}`, score: cell.score },
    geometry: { type: "Polygon", coordinates: [[
      [cell.west, cell.south], [cell.west + 0.59, cell.south], [cell.west + 0.59, cell.south + 0.49],
      [cell.west, cell.south + 0.49], [cell.west, cell.south],
    ]] },
  })) };
  const source = await GeoJsonDataSource.load(data, { stroke: Color.WHITE, strokeWidth: 1 });
  if (viewer.isDestroyed()) return {};
  await viewer.dataSources.add(source);
  if (viewer.isDestroyed()) return {};
  let disposed = false;
  let threshold = 70;
  let opacity = 0.85;
  let classified = true;
  const colors = [Color.fromCssColorString("#36b9cd"), Color.fromCssColorString("#f6c76e"), Color.fromCssColorString("#f36e70")];
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const update = (): void => {
    if (!active()) return;
    const counts = [0, 0, 0];
    for (const entity of source.entities.values) {
      const properties: unknown = entity.properties?.getValue(viewer.clock.currentTime);
      const value = readSampleScore(properties);
      if (value === undefined || !entity.polygon) continue;
      const category = classifySampleValue(value, threshold);
      counts[category] += 1;
      entity.polygon.height = new ConstantProperty(1500);
      entity.polygon.material = new ColorMaterialProperty((classified ? colors[category] : colors[0]).withAlpha(opacity));
    }
    report(classified ? `30 个合成分区，按 score 属性分级：青色 <${threshold / 2}（${counts[0]} 区）；黄色 ≥${threshold / 2} 且 <${threshold}（${counts[1]} 区）；红色 ≥${threshold}（${counts[2]} 区）。` : "当前统一着色；切回属性分级可比较各合成分区的模拟指标。");
    viewer.scene.requestRender();
  };
  update();
  viewer.camera.setView({ destination: Rectangle.fromDegrees(109.7, 27.7, 114.1, 31) });
  return {
    actions: [
      { label: "属性分级 / 统一颜色", run: (): void => { classified = !classified; update(); } },
      { label: "查看最高值分区", run: (): void => {
        if (!active()) return;
        let maximum = -Infinity;
        for (const entity of source.entities.values) {
          const properties: unknown = entity.properties?.getValue(viewer.clock.currentTime);
          const value = readSampleScore(properties);
          if (value !== undefined && value > maximum) { maximum = value; viewer.selectedEntity = entity; }
        }
        report(`${viewer.selectedEntity?.name ?? "合成分区"} 的模拟 score 为 ${maximum}；该指标仅用于属性分级演示。`);
      } },
    ],
    sliders: [
      { id: "thematic-threshold", label: "高值分级阈值", min: 20, max: 100, step: 2, value: threshold, onChange: (value: number): void => { threshold = value; update(); } },
      { id: "thematic-opacity", label: "专题层透明度", min: 0.15, max: 1, step: 0.05, value: opacity, onChange: (value: number): void => { opacity = value; update(); } },
    ],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    },
  };
}
