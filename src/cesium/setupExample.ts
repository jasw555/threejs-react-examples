import type { Viewer } from "cesium";
import type { ExampleSession } from "./types";
import { setupLayers } from "./scenes/layers";
import { setupGeometry } from "./scenes/geometry";
import { setupCamera } from "./scenes/camera";
import { setupVisualization } from "./scenes/visualization";
import { setupFlooding } from "./scenes/flooding";
import { setupInteractions } from "./scenes/interactions";
import { setupModels } from "./scenes/models";
import { setupDigitalCity } from "./scenes/digitalCity";
import { ANALYSIS_EXAMPLE_IDS, DATA_EXAMPLE_IDS } from "./sceneGroups";

/**
 * 把目录 id 分派到场景实现，分析与数据模块按需加载以降低首屏成本。
 * 每次 await 都是路由退出点：懒加载完成后先检查 Viewer，场景内部的网络 await 也须同样检查。
 * 返回会话的资源清理由页面执行；未知 id 抛错以暴露目录与实现不一致，避免显示空白场景。
 */
export async function setupExample(id: string, viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  if (viewer.isDestroyed()) return {};
  if (DATA_EXAMPLE_IDS.includes(id)) {
    const { setupDataExample } = await import("./scenes/dataExamples");
    return viewer.isDestroyed() ? {} : setupDataExample(id, viewer, report);
  }
  if (ANALYSIS_EXAMPLE_IDS.includes(id)) {
    const { setupAnalysisExample } = await import("./scenes/analysisExamples");
    return viewer.isDestroyed() ? {} : setupAnalysisExample(id, viewer, report);
  }
  if (["globe", "imagery", "grid", "terrain", "geojson", "split"].includes(id)) return setupLayers(id, viewer, report);
  if (["points", "polylines", "polygons", "volumes"].includes(id)) return setupGeometry(id, viewer);
  if (["camera", "scene-mode"].includes(id)) return setupCamera(id, viewer, report);
  if (["flylines", "flight", "heatmap", "bars", "pulse"].includes(id)) return setupVisualization(id, viewer, report);
  if (["picking", "distance", "area", "drawing", "clipping"].includes(id)) return setupInteractions(id, viewer, report);
  if (["model", "tiles3d"].includes(id)) return setupModels(id, viewer, report);
  if (id === "flooding") return setupFlooding(viewer, report);
  if (id === "digital-twin") return setupDigitalCity(viewer, report);
  throw new Error(`未实现的示例：${id}`);
}
