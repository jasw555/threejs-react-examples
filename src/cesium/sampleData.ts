import { Cartesian2, Cartesian3, Color, LabelStyle, NearFarScalar, Viewer, type Entity } from "cesium";

export interface DemoCity { name: string; longitude: number; latitude: number; value: number }

/** 位置用于展示，value 为演示指标，不代表实际人口或经济统计。 */
export const DEMO_CITIES: DemoCity[] = [
  { name: "武汉", longitude: 114.305, latitude: 30.593, value: 76 },
  { name: "北京", longitude: 116.407, latitude: 39.904, value: 95 },
  { name: "上海", longitude: 121.474, latitude: 31.23, value: 88 },
  { name: "广州", longitude: 113.264, latitude: 23.129, value: 62 },
  { name: "成都", longitude: 104.067, latitude: 30.572, value: 58 },
  { name: "西安", longitude: 108.94, latitude: 34.341, value: 44 },
];

/** 返回本次创建的实体，便于会话仅清理自己的标注，不影响同一 Viewer 中的其他数据。 */
export function addCityLabels(viewer: Viewer): Entity[] {
  return DEMO_CITIES.map((city: DemoCity): Entity => viewer.entities.add({
      name: city.name,
      position: Cartesian3.fromDegrees(city.longitude, city.latitude, 2500),
      point: { pixelSize: 9, color: Color.fromCssColorString("#55e0cf"), outlineColor: Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Infinity },
      label: { text: city.name, font: "15px sans-serif", pixelOffset: new Cartesian2(0, -24), style: LabelStyle.FILL_AND_OUTLINE, outlineWidth: 3, scaleByDistance: new NearFarScalar(10_000, 1.2, 20_000_000, 0.6), disableDepthTestDistance: Infinity },
    }));
}

/** 中国区域的统一总览；采用椭球高程，相机不会跟随任何演示实体。 */
export function viewChina(viewer: Viewer): void {
  viewer.camera.setView({ destination: Cartesian3.fromDegrees(111, 31, 5_800_000) });
}
