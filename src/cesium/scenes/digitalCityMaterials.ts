import { Color, Material } from "cesium";

/**
 * st 每单位对应 6 m，fract 划分窗格，确定性哈希决定点亮比例。
 * t<0 标记屋顶/底面并关闭窗格；uv 超过 0..1，配套 Primitive 必须禁用顶点压缩。
 */
export function createBuildingMaterial(): Material {
  return new Material({ fabric: { type: "DigitalCityBuildings", uniforms: { time: 0, scan: 1, intensity: 1 }, source: `
    czm_material czm_getMaterial(czm_materialInput materialInput) {
      czm_material m = czm_getDefaultMaterial(materialInput);
      vec2 uv = materialInput.st;
      vec2 cell = fract(uv);
      float seed = fract(sin(dot(floor(uv), vec2(127.1, 311.7))) * 43758.5453);
      float pane = step(0.16, cell.x) * step(cell.x, 0.76) * step(0.18, cell.y) * step(cell.y, 0.62);
      float wall = step(0.0, uv.y);
      float lit = pane * step(0.28, seed) * wall;
      float height = clamp(uv.y / 48.0, 0.0, 1.0);
      vec3 facade = mix(vec3(0.012, 0.047, 0.085), vec3(0.035, 0.19, 0.26), height);
      vec3 window = mix(vec3(0.02, 0.58, 0.78), vec3(0.72, 0.51, 0.22), step(0.92, seed));
      float band = exp(-pow((uv.y - mod(time * 5.0, 60.0)) / 1.2, 2.0)) * scan * wall;
      m.diffuse = facade;
      m.emission = (window * lit * 0.58 + vec3(0.08, 0.55, 0.75) * band * 0.65) * intensity;
      m.alpha = 1.0;
      return m;
    }` }, translucent: false });
}

/** 程序化波纹只改变明暗，不依赖外部纹理；time 与车辆及扫描使用同一累计时间。 */
export function createWaterMaterial(): Material {
  return new Material({ fabric: { type: "DigitalCityWater", uniforms: { time: 0 }, source: `
    czm_material czm_getMaterial(czm_materialInput materialInput) {
      czm_material m = czm_getDefaultMaterial(materialInput);
      vec2 uv = materialInput.st;
      float waves = sin(uv.y * 380.0 + sin(uv.x * 47.0 + time) * 2.0 - time * 2.0);
      float gleam = pow(max(0.0, waves), 14.0);
      m.diffuse = vec3(0.005, 0.055, 0.095);
      m.emission = vec3(0.02, 0.32, 0.42) * gleam * 0.24;
      m.alpha = 1.0;
      return m;
    }` }, translucent: false });
}

/** s 驱动沿线移动的脉冲，t 形成横向柔边；每条 Polyline 必须独占返回材质以免双重销毁。 */
export function createTrafficMaterial(): Material {
  return new Material({ fabric: { type: "DigitalCityTraffic", uniforms: { time: 0, color: Color.fromCssColorString("#ffb766") }, source: `
    czm_material czm_getMaterial(czm_materialInput materialInput) {
      czm_material m = czm_getDefaultMaterial(materialInput);
      float phase = fract(materialInput.st.s * 4.0 - time * 0.13);
      float tail = pow(phase, 16.0);
      float core = exp(-pow((materialInput.st.t - 0.5) * 4.5, 2.0));
      m.diffuse = color.rgb;
      m.emission = color.rgb * tail * 1.2;
      m.alpha = (0.18 + tail * 0.82) * core;
      return m;
    }` } });
}

/** 圆面 UV 转成极坐标：角度控制扫描扇形，半径控制扩散环，边缘环保持固定。 */
export function createRadarMaterial(): Material {
  return new Material({ fabric: { type: "DigitalCityRadar", uniforms: { time: 0 }, source: `
    czm_material czm_getMaterial(czm_materialInput materialInput) {
      czm_material m = czm_getDefaultMaterial(materialInput);
      vec2 p = (materialInput.st - 0.5) * 2.0;
      float r = length(p);
      float angle = atan(p.y, p.x);
      float sweep = pow(1.0 - fract((angle - time * 0.5) / czm_twoPi), 16.0);
      float radius = fract(time * 0.17);
      float ring = exp(-pow((r - radius) / 0.012, 2.0)) * (1.0 - radius);
      float boundary = exp(-pow((r - 0.99) / 0.007, 2.0));
      m.diffuse = vec3(0.03, 0.6, 0.68);
      m.emission = vec3(0.04, 0.7, 0.8) * (ring + boundary) * 0.35;
      m.alpha = (sweep * 0.12 + ring * 0.34 + boundary * 0.2) * step(r, 1.0);
      return m;
    }` } });
}
