import { Cartesian3, Viewer } from "cesium";
import { addCityLabels, DEMO_CITIES, viewChina } from "../sampleData";
import type { ExampleSession } from "../types";

/**
 * 创建相机飞行或场景模式切换示例。城市标注属于本次 Viewer，由页面销毁 Viewer 时统一回收。
 * morphTo 系列在地球与投影平面之间过渡；flyTo 则仅改变当前场景中的相机位置与朝向。
 */
export function setupCamera(id: string, viewer: Viewer, report: (message: string) => void): ExampleSession {
  addCityLabels(viewer);
  viewChina(viewer);
  if (id === "scene-mode") {
    return { actions: [
      { label: "三维地球", run: (): void => { viewer.scene.morphTo3D(1); report("当前目标：三维地球。拖动旋转，滚轮缩放。"); } },
      { label: "二维地图", run: (): void => { viewer.scene.morphTo2D(1); report("当前目标：二维地图。拖动平移，滚轮缩放。"); } },
      { label: "哥伦布视图", run: (): void => { viewer.scene.morphToColumbusView(1); report("当前目标：哥伦布视图，使用倾斜的地图平面。"); } },
    ] };
  }
  return { actions: DEMO_CITIES.map((city) => ({ label: `飞往${city.name}`, run: (): void => {
    // 经纬度使用度、高度使用椭球高程 m；orientation 使用弧度，向南偏移相机后朝北俯视城市。
    viewer.camera.flyTo({ destination: Cartesian3.fromDegrees(city.longitude, city.latitude - 0.5, 100_000), orientation: { heading: 0, pitch: -0.95, roll: 0 }, duration: 1.5 });
    report(`${city.name} · ${city.longitude.toFixed(3)}°E / ${city.latitude.toFixed(3)}°N`);
  } })) };
}
