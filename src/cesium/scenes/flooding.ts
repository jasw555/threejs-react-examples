import { Cartesian3, Color, ConstantProperty, Viewer } from "cesium";
import type { ExampleSession } from "../types";

/**
 * 用平面水位与合成建筑演示遮挡关系，所有高度均相对 WGS84 椭球，不是离地水深或洪水淹没结果。
 * 水面只改变 polygon.height；这里没有地形连通性分析、水体体积计算或水动力模拟。
 * 同步创建的实体跟随 Viewer 生命周期，不持有页面外部的资源。
 */
export function setupFlooding(viewer: Viewer, report: (message: string) => void): ExampleSession {
  for (let index = 0; index < 12; index += 1) {
    const height = 25 + (index * 17 % 75);
    // BoxGraphics 以中心定位，抬高半个建筑高度后，底面才位于 0 m 椭球面附近。
    viewer.entities.add({ name: `演示建筑 ${index + 1} · ${height} m`, position: Cartesian3.fromDegrees(114.3 + (index % 4) * 0.0018, 30.59 + Math.floor(index / 4) * 0.002, height / 2), box: { dimensions: new Cartesian3(95, 100, height), material: Color.fromCssColorString("#e4b487") } });
  }
  const water = viewer.entities.add({ name: "演示水面", polygon: { hierarchy: Cartesian3.fromDegreesArray([114.298, 30.588, 114.308, 30.588, 114.308, 30.596, 114.298, 30.596]), height: 20, material: Color.DEEPSKYBLUE.withAlpha(0.65) } });
  viewer.camera.setView({ destination: Cartesian3.fromDegrees(114.303, 30.582, 1000), orientation: { heading: 0, pitch: -0.65, roll: 0 } });
  report("合成园区水位演示：调整水面高度观察空间遮挡，不包含真实地形与水动力计算。");
  return { sliders: [{ id: "level", label: "水位高度", min: 0, max: 100, step: 1, value: 20, unit: "m", onChange: (value: number): void => { if (water.polygon) water.polygon.height = new ConstantProperty(value); report(`当前演示水位：${value} m（相对 WGS84 椭球）。`); } }] };
}
