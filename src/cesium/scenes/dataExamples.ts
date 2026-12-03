import type { Viewer } from "cesium";
import type { ExampleSession } from "../types";
import { setupOnlineData } from "./dataOnline";
import { setupClustering, setupPointPrimitives } from "./dataPoints";
import { setupThematicData } from "./dataThematic";
import { setupCzmlData, setupKmlData } from "./dataTimeline";
import { setupWfsData } from "./dataWfs";
import { setupImageOverlay } from "./dataOverlay";
import { setupCoordinateScene } from "./dataCoordinatesScene";
import { setupGeoJsonExport } from "./dataExport";
import { setupCameraTour } from "./dataTour";

/**
 * 数据类场景的懒加载入口；目录 id 在此与实际实现一一对应。
 * 调用方负责销毁 Viewer，场景会话只释放自己添加的图层、实体、监听器和定时器。
 * 子场景中的异步加载仍需再次检查 isDestroyed，因为模块加载后用户可能立即切换路由。
 */
export async function setupDataExample(id: string, viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  if (viewer.isDestroyed()) return {};
  switch (id) {
    case "wms":
    case "wmts": return setupOnlineData(id, viewer, report);
    case "czml": return setupCzmlData(viewer, report);
    case "kml": return setupKmlData(viewer, report);
    case "clustering": return setupClustering(viewer, report);
    case "thematic": return setupThematicData(viewer, report);
    case "primitives": return setupPointPrimitives(viewer, report);
    case "wfs": return setupWfsData(viewer, report);
    case "image-overlay": return setupImageOverlay(viewer, report);
    case "coordinates": return setupCoordinateScene(viewer, report);
    case "geojson-export": return setupGeoJsonExport(viewer, report);
    case "camera-tour": return setupCameraTour(viewer, report);
    default: throw new Error(`不支持的数据示例：${id}`);
  }
}
