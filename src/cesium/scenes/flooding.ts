import { Cartesian3, Color, ConstantProperty, Viewer } from "cesium";
import type { ExampleSession } from "../types";

/**
 * 水面是等高多边形，滑块控制 WGS84 椭球高程。
 */
export function setupFlooding(viewer: Viewer, report: (message: string) => void): ExampleSession {
  for (let index = 0; index < 12; index += 1) {
    const height = 25 + (index * 17 % 75);
    // BoxGraphics 以中心定位，抬高半个建筑高度后，底面才位于 0 m 椭球面附近。
    viewer.entities.add({ name: `演示建筑 ${index + 1} · ${height} m`, position: Cartesian3.fromDegrees(114.3 + (index % 4) * 0.0018, 30.59 + Math.floor(index / 4) * 0.002, height / 2), box: { dimensions: new Cartesian3(95, 100, height), material: Color.fromCssColorString("#e4b487") } });
  }
  const water = viewer.entities.add({ name: "演示水面", polygon: { hierarchy: Cartesian3.fromDegreesArray([114.298, 30.588, 114.308, 30.588, 114.308, 30.596, 114.298, 30.596]), height: 20, material: Color.DEEPSKYBLUE.withAlpha(0.65) } });
  viewer.camera.setView({ destination: Cartesian3.fromDegrees(114.303, 30.582, 1000), orientation: { heading: 0, pitch: -0.65, roll: 0 } });
  report("拖动滑块升降水面，观察建筑上的水线。高度以 WGS84 椭球为基准。");
  return { sliders: [{ id: "level", label: "水位高度", min: 0, max: 100, step: 1, value: 20, unit: "m", onChange: (value: number): void => { if (water.polygon) water.polygon.height = new ConstantProperty(value); report(`水面椭球高程 ${value} m。`); } }] };
}
