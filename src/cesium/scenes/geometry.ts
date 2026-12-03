import {
  Cartesian3, Color, ColorMaterialProperty, ConstantProperty, Entity, PolygonHierarchy,
  PolylineArrowMaterialProperty, PolylineDashMaterialProperty, PolylineGlowMaterialProperty, Viewer,
} from "cesium";
import { addCityLabels, viewChina } from "../sampleData";
import type { ExampleSession } from "../types";

const CYAN = Color.fromCssColorString("#58dac9");
const ORANGE = Color.fromCssColorString("#ffad66");

/** 三条线复用相同的三点抬高结构，对比屏幕像素线宽以及发光、虚线和箭头材质。 */
function setupLines(viewer: Viewer): ExampleSession {
  const materials = [new PolylineGlowMaterialProperty({ color: CYAN, glowPower: 0.25 }), new PolylineDashMaterialProperty({ color: ORANGE, dashLength: 20 }), new PolylineArrowMaterialProperty(Color.SKYBLUE)];
  const lines = materials.map((material, index: number): Entity => viewer.entities.add({
    name: ["发光线", "虚线", "箭头线"][index],
    // 每组三元组为经度 °、纬度 °、椭球高程 m；抬高中间点形成可见的空间折线。
    polyline: { positions: Cartesian3.fromDegreesArrayHeights([105, 31 - index * 2, 10_000, 111, 33 - index * 2, 120_000, 118, 31 - index * 2, 10_000]), width: 8, material },
  }));
  viewChina(viewer);
  return { sliders: [{ id: "width", label: "线宽", min: 2, max: 20, step: 1, value: 8, unit: "px", onChange: (value: number): void => { for (const line of lines) if (line.polyline) line.polyline.width = new ConstantProperty(value); } }] };
}

/** 用同一观察角度比较平面、带孔与拉伸面；孔通过 PolygonHierarchy 层级表达，而不是覆盖一块透明面。 */
function setupPolygons(viewer: Viewer): ExampleSession {
  viewer.entities.add({ name: "普通多边形", polygon: { hierarchy: Cartesian3.fromDegreesArray([109, 30, 110, 30, 110.3, 31, 109.5, 31.3]), material: CYAN.withAlpha(0.7), outline: true, outlineColor: Color.WHITE } });
  viewer.entities.add({ name: "带孔多边形", polygon: {
    hierarchy: new PolygonHierarchy(Cartesian3.fromDegreesArray([111, 30, 112.4, 30, 112.4, 31.3, 111, 31.3]), [new PolygonHierarchy(Cartesian3.fromDegreesArray([111.4, 30.4, 111.4, 30.9, 112, 30.9, 112, 30.4]))]),
    material: ORANGE.withAlpha(0.8), height: 0, outline: true,
  } });
  // extrudedHeight 是另一端面的椭球高程；这里从默认 0 m 底面拉伸，数值才等于实体高度。
  const extruded = viewer.entities.add({ name: "拉伸多边形", polygon: { hierarchy: Cartesian3.fromDegreesArray([113, 30, 114, 30, 114.5, 31, 113.5, 31.4]), extrudedHeight: 60_000, material: Color.SKYBLUE.withAlpha(0.8), outline: true } });
  viewer.camera.setView({ destination: Cartesian3.fromDegrees(111.7, 28, 480_000), orientation: { heading: 0, pitch: -0.85, roll: 0 } });
  return { sliders: [{ id: "extrusion", label: "拉伸高度", min: 0, max: 150_000, step: 5000, value: 60_000, unit: "m", onChange: (value: number): void => { if (extruded.polygon) extruded.polygon.extrudedHeight = new ConstantProperty(value); } }] };
}

/** 盒体、圆锥和球的位置是几何中心；走廊由地表路径与米制宽度生成，墙体高度由各顶点给出。 */
function setupVolumes(viewer: Viewer): ExampleSession {
  // 所有体对象有意共享一个 MaterialProperty，调整透明度会一起更新，无需逐实体替换材质。
  const material = new ColorMaterialProperty(CYAN.withAlpha(0.8));
  viewer.entities.add({ name: "盒子", position: Cartesian3.fromDegrees(112, 30, 30_000), box: { dimensions: new Cartesian3(50_000, 50_000, 60_000), material } });
  viewer.entities.add({ name: "圆锥", position: Cartesian3.fromDegrees(113, 30, 40_000), cylinder: { length: 80_000, topRadius: 0, bottomRadius: 35_000, material } });
  viewer.entities.add({ name: "球", position: Cartesian3.fromDegrees(114, 30, 35_000), ellipsoid: { radii: new Cartesian3(35_000, 35_000, 35_000), material } });
  viewer.entities.add({ name: "走廊", corridor: { positions: Cartesian3.fromDegreesArray([111.8, 29, 113, 29.4, 114, 29]), width: 18_000, material } });
  viewer.entities.add({ name: "墙体", wall: { positions: Cartesian3.fromDegreesArrayHeights([111.8, 30.8, 40_000, 113, 31.1, 70_000, 114.2, 30.8, 40_000]), material } });
  viewer.camera.setView({ destination: Cartesian3.fromDegrees(113, 27, 420_000), orientation: { heading: 0, pitch: -0.8, roll: 0 } });
  return { sliders: [{ id: "opacity", label: "透明度", min: 0.1, max: 1, step: 0.05, value: 0.8, onChange: (value: number): void => { material.color = new ConstantProperty(CYAN.withAlpha(value)); } }] };
}

/**
 * 路由到基础 Entity 几何示例；所有实体由所属 Viewer 管理，本模块不创建独立 GPU 资源或异步监听器。
 * 控件写入 ConstantProperty，使 Cesium 的属性变化机制能追踪几何与材质更新。
 */
export function setupGeometry(id: string, viewer: Viewer): ExampleSession {
  if (id === "polylines") return setupLines(viewer);
  if (id === "polygons") return setupPolygons(viewer);
  if (id === "volumes") return setupVolumes(viewer);
  addCityLabels(viewer);
  viewChina(viewer);
  return { actions: [{ label: "显示 / 隐藏标签", run: (): void => { for (const entity of viewer.entities.values) if (entity.label) entity.label.show = new ConstantProperty(!(entity.label.show?.getValue(viewer.clock.currentTime) ?? true)); } }] };
}
