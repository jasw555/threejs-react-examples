import {
  Cartesian2, Cartesian3, Cartographic, Cesium3DTileset, ClippingPlane, ClippingPlaneCollection,
  Color, ConstantPositionProperty, ConstantProperty, EllipsoidGeodesic,
  HeadingPitchRange, JulianDate, LabelStyle, Math as CesiumMath, Matrix4, Plane,
  PostProcessStage, ScreenSpaceEventHandler, ScreenSpaceEventType, ShadowMode, Transforms,
  type Entity, type Viewer,
} from "cesium";
import type { ExampleSession } from "../types";
import { setupTerrainAnalysis } from "./terrainAnalysis";
import { setupSpatialEffect } from "./spatialEffects";

type Reporter = (message: string) => void;

function removeEntities(viewer: Viewer, entities: Entity[]): void {
  if (!viewer.isDestroyed()) {
    entities.forEach((entity: Entity): void => { viewer.entities.remove(entity); });
    viewer.scene.requestRender();
  }
  entities.length = 0;
}

function focus(viewer: Viewer, target: Cartesian3, range: number, pitch = -0.65): void {
  if (viewer.isDestroyed()) return;
  viewer.camera.lookAt(target, new HeadingPitchRange(0.25, pitch, range));
  viewer.camera.lookAtTransform(Matrix4.IDENTITY);
  viewer.scene.requestRender();
}

/** 圆面只用于示意；点是否入选按椭球测地距离判断，避免直接比较经纬度差。 */
function setupBuffer(viewer: Viewer, report: Reporter): ExampleSession {
  let center = Cartographic.fromDegrees(114.3, 30.59);
  let radius = 25_000;
  let disposed = false;
  const points = Array.from({ length: 20 }, (_: unknown, index: number): Cartographic => Cartographic.fromDegrees(
    113.8 + (index % 5) * 0.25 + Math.sin(index * 2.1) * 0.045,
    30.23 + Math.floor(index / 5) * 0.24 + Math.cos(index) * 0.035,
  ));
  const region = viewer.entities.add({ position: Cartesian3.fromRadians(center.longitude, center.latitude), ellipse: {
    semiMajorAxis: radius, semiMinorAxis: radius, material: Color.CYAN.withAlpha(0.2), outline: true, outlineColor: Color.CYAN, height: 0,
  } });
  const origin = viewer.entities.add({ position: Cartesian3.fromRadians(center.longitude, center.latitude), point: { pixelSize: 12, color: Color.WHITE, outlineColor: Color.CYAN, outlineWidth: 3, disableDepthTestDistance: Infinity } });
  const markers = points.map((point: Cartographic, index: number): Entity => viewer.entities.add({
    name: `模拟站点 ${index + 1}`, position: Cartesian3.fromRadians(point.longitude, point.latitude, 20),
    point: { pixelSize: 9, color: Color.GRAY, outlineColor: Color.WHITE, outlineWidth: 1, disableDepthTestDistance: Infinity },
    label: { text: `${index + 1}`, font: "12px sans-serif", style: LabelStyle.FILL_AND_OUTLINE, outlineWidth: 3, pixelOffset: new Cartesian2(0, -19), disableDepthTestDistance: Infinity },
  }));
  const refresh = (): void => {
    if (disposed || viewer.isDestroyed()) return;
    const position = new ConstantPositionProperty(Cartesian3.fromRadians(center.longitude, center.latitude));
    region.position = position; origin.position = position;
    if (region.ellipse) {
      region.ellipse.semiMajorAxis = new ConstantProperty(radius);
      region.ellipse.semiMinorAxis = new ConstantProperty(radius);
    }
    let included = 0;
    const selected: number[] = [];
    markers.forEach((marker: Entity, index: number): void => {
      const distance = new EllipsoidGeodesic(center, points[index]).surfaceDistance;
      const inside = distance <= radius;
      if (inside) { included += 1; selected.push(index + 1); }
      if (marker.point) marker.point.color = new ConstantProperty(inside ? Color.LIME : Color.SLATEGRAY);
    });
    report(`半径 ${radius / 1000} km · 范围内 ${included}/${points.length} 个模拟站点${included > 0 ? `（${selected.join("、")}）` : ""}。按 WGS84 测地线距离筛选；圆面为范围示意。点击地球可移动中心。`);
    viewer.scene.requestRender();
  };
  const handler = new ScreenSpaceEventHandler(viewer.canvas);
  handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent): void => {
    if (disposed || viewer.isDestroyed()) return;
    const position = viewer.camera.pickEllipsoid(event.position, viewer.scene.globe.ellipsoid);
    if (position) { center = Cartographic.fromCartesian(position); refresh(); }
  }, ScreenSpaceEventType.LEFT_CLICK);
  const reset = (): void => focus(viewer, Cartesian3.fromRadians(center.longitude, center.latitude), 190_000, -1.3);
  refresh(); reset();
  const entities = [region, origin, ...markers];
  return { actions: [{ label: "定位缓冲范围", run: reset }], sliders: [{ id: "buffer-radius", label: "缓冲半径", min: 5, max: 80, step: 1, value: 25, unit: "km", onChange: (value: number): void => { radius = value * 1000; refresh(); } }], dispose: (): void => {
    if (disposed) return; disposed = true;
    if (!handler.isDestroyed()) handler.destroy();
    removeEntities(viewer, entities);
  } };
}

/** 阴影和天气均使用本地简单街区，不请求远程模型。 */
function createDistrict(viewer: Viewer): { center: Cartesian3; entities: Entity[] } {
  const center = Cartesian3.fromDegrees(114.3, 30.59);
  const transform = Transforms.eastNorthUpToFixedFrame(center);
  const position = (x: number, y: number, z: number): Cartesian3 => Matrix4.multiplyByPoint(transform, new Cartesian3(x, y, z), new Cartesian3());
  const entities = [viewer.entities.add({ position: position(0, 0, -10), box: { dimensions: new Cartesian3(2300, 1900, 20), material: Color.fromCssColorString("#a1b6bd"), shadows: ShadowMode.RECEIVE_ONLY } })];
  for (let index = 0; index < 9; index += 1) {
    const height = 120 + (index % 4) * 105;
    entities.push(viewer.entities.add({ position: position(-640 + index % 3 * 580, -500 + Math.floor(index / 3) * 480, height / 2), box: {
      dimensions: new Cartesian3(190, 160, height), material: Color.fromCssColorString(index % 2 === 0 ? "#367c9c" : "#5ab0b7"), shadows: ShadowMode.ENABLED,
    } }));
  }
  return { center, entities };
}

/** 固定 UTC 日期并换算北京时间，实际阴影使用 Cesium 太阳方向；退出恢复用户时钟。 */
function setupShadows(viewer: Viewer, report: Reporter): ExampleSession {
  const district = createDistrict(viewer);
  const scene = viewer.scene;
  const original = { shadows: viewer.shadows, terrain: viewer.terrainShadows, lighting: scene.globe.enableLighting,
    time: JulianDate.clone(viewer.clock.currentTime), animate: viewer.clock.shouldAnimate,
    soft: viewer.shadowMap.softShadows, distance: viewer.shadowMap.maximumDistance };
  viewer.shadows = true;
  viewer.terrainShadows = ShadowMode.RECEIVE_ONLY;
  viewer.shadowMap.softShadows = true;
  viewer.shadowMap.maximumDistance = 10_000;
  scene.globe.enableLighting = true;
  viewer.clock.shouldAnimate = false;
  const midnight = JulianDate.fromIso8601("2026-06-20T16:00:00Z");
  let hour = 9;
  let running = false;
  let disposed = false;
  let previous = performance.now();
  const setTime = (): void => {
    if (disposed || viewer.isDestroyed()) return;
    viewer.clock.currentTime = JulianDate.addSeconds(midnight, hour * 3600, new JulianDate());
    scene.requestRender();
  };
  const status = (): void => report(`2026-06-21 · 北京时间 ${Math.floor(hour).toString().padStart(2, "0")}:${Math.floor(hour % 1 * 60).toString().padStart(2, "0")} · 武汉附近合成街区。真实太阳方向驱动投影；${running ? "正在演示日照变化" : "拖动时间观察阴影"}。`);
  let lastMinute = -1;
  const removeFrame = scene.preUpdate.addEventListener((): void => {
    if (disposed || viewer.isDestroyed()) return;
    const now = performance.now();
    const delta = Math.min((now - previous) / 1000, 0.1); previous = now;
    if (!running) return;
    hour += delta / 8;
    if (hour > 18) hour = 6;
    setTime();
    const minute = Math.floor(hour * 60);
    if (minute !== lastMinute) { lastMinute = minute; status(); }
  });
  setTime(); status(); focus(viewer, district.center, 3100, -0.65);
  return { actions: [
    { label: "播放 / 暂停日照", run: (): void => { if (disposed || viewer.isDestroyed()) return; running = !running; previous = performance.now(); status(); } },
    { label: "阴影开关", run: (): void => { if (disposed || viewer.isDestroyed()) return; viewer.shadows = !viewer.shadows; scene.requestRender(); report(viewer.shadows ? "日照阴影已开启。" : "日照阴影已关闭。"); } },
    { label: "重置视角", run: (): void => focus(viewer, district.center, 3100, -0.65) },
  ], sliders: [{ id: "sun-hour", label: "北京时间", min: 6, max: 18, step: 0.25, value: 9, unit: "h", onChange: (value: number): void => { hour = value; running = false; setTime(); status(); } }], dispose: (): void => {
    if (disposed) return; disposed = true; removeFrame();
    if (!viewer.isDestroyed()) {
      viewer.shadows = original.shadows; viewer.terrainShadows = original.terrain;
      viewer.shadowMap.softShadows = original.soft; viewer.shadowMap.maximumDistance = original.distance;
      scene.globe.enableLighting = original.lighting;
      viewer.clock.currentTime = original.time; viewer.clock.shouldAnimate = original.animate;
    }
    removeEntities(viewer, district.entities);
  } };
}

// 屏幕空间效果，不与地形碰撞。按画布宽高比校正 uv，避免窄屏雨滴/雪花被拉伸。
// 哈希为各网格生成固定随机值，elapsed 控制运动，暂停时图案及时间同时冻结。
const WEATHER_SHADER = `
uniform sampler2D colorTexture;
uniform float elapsed;
uniform float density;
uniform float snowMode;
in vec2 v_textureCoordinates;
float hashCell(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float snowLayer(vec2 uv, float scale, float rate) {
  vec2 p = uv * scale + vec2(sin(elapsed * 0.25) * 0.6, elapsed * rate);
  vec2 cell = floor(p);
  vec2 offset = vec2(hashCell(cell), hashCell(cell + 4.2)) * 0.45 - 0.225;
  float flake = 1.0 - smoothstep(0.035, 0.14, length(fract(p) - 0.5 - offset));
  return flake * step(hashCell(cell + 17.0), density);
}
void main() {
  vec4 original = texture(colorTexture, v_textureCoordinates);
  vec2 uv = v_textureCoordinates;
  uv.x *= czm_viewport.z / czm_viewport.w;
  float weather = 0.0;
  if (snowMode > 0.5) {
    weather = snowLayer(uv, 18.0, 0.7) * 0.55 + snowLayer(uv, 31.0, 1.1) * 0.35 + snowLayer(uv, 47.0, 1.7) * 0.22;
  } else {
    uv.x += uv.y * 0.19;
    vec2 rain = uv * vec2(95.0, 19.0) + vec2(0.0, elapsed * 11.0);
    vec2 cell = floor(rain);
    float streak = (1.0 - smoothstep(0.01, 0.075, abs(fract(rain.x) - 0.5))) * pow(fract(rain.y), 3.0);
    weather = streak * step(hashCell(cell), density) * 0.65;
  }
  vec3 cooled = mix(original.rgb, original.rgb * vec3(0.78, 0.88, 1.0), 0.25);
  out_FragColor = vec4(mix(cooled, vec3(0.88, 0.94, 1.0), clamp(weather, 0.0, 0.9)), original.a);
}`;

function setupWeather(viewer: Viewer, report: Reporter): ExampleSession {
  const district = createDistrict(viewer);
  const scene = viewer.scene;
  let elapsed = 0;
  let density = 0.6;
  let snow = false;
  let running = true;
  let disposed = false;
  let previous = performance.now();
  const stage = new PostProcessStage({ name: "local-weather", fragmentShader: WEATHER_SHADER, uniforms: {
    elapsed: (): number => elapsed, density: (): number => density, snowMode: (): number => snow ? 1 : 0,
  } });
  scene.postProcessStages.add(stage);
  const status = (): void => report(`${snow ? "降雪" : "降雨"} · 密度 ${(density * 100).toFixed(0)}% · ${running ? "播放中" : "已暂停"}。屏幕空间雨雪后处理，合成街区仅用于效果演示。`);
  const removeFrame = scene.preUpdate.addEventListener((): void => {
    if (disposed || viewer.isDestroyed()) return;
    const now = performance.now();
    const delta = Math.min((now - previous) / 1000, 0.1); previous = now;
    if (running && stage.enabled) { elapsed += delta; scene.requestRender(); }
  });
  focus(viewer, district.center, 2800, -0.45); status();
  return { actions: [
    { label: "切换雨 / 雪", run: (): void => { if (disposed || viewer.isDestroyed()) return; snow = !snow; scene.requestRender(); status(); } },
    { label: "暂停 / 继续", run: (): void => { if (disposed || viewer.isDestroyed()) return; running = !running; previous = performance.now(); status(); } },
    { label: "效果开关", run: (): void => { if (disposed || viewer.isDestroyed()) return; stage.enabled = !stage.enabled; scene.requestRender(); report(stage.enabled ? "雨雪效果已开启。" : "雨雪效果已关闭，当前显示原始场景。"); } },
    { label: "重置视角", run: (): void => focus(viewer, district.center, 2800, -0.45) },
  ], sliders: [{ id: "weather-density", label: "粒子密度", min: 0.1, max: 1, step: 0.05, value: 0.6, unit: "×", onChange: (value: number): void => { if (disposed || viewer.isDestroyed()) return; density = value; scene.requestRender(); status(); } }], dispose: (): void => {
    if (disposed) return; disposed = true; removeFrame();
    if (!viewer.isDestroyed()) scene.postProcessStages.remove(stage);
    if (!stage.isDestroyed()) stage.destroy();
    removeEntities(viewer, district.entities);
  } };
}

/** Tiles 根变换定义局部裁剪坐标；异步晚到的 tileset 尚未入集合，需主动 destroy。 */
async function setupTilesClipping(viewer: Viewer, report: Reporter): Promise<ExampleSession> {
  const tileset = await Cesium3DTileset.fromUrl(`${import.meta.env.BASE_URL}cesium-demo/tileset.json`, { maximumScreenSpaceError: 4 });
  if (viewer.isDestroyed()) { tileset.destroy(); return {}; }
  viewer.scene.primitives.add(tileset);
  const clipPlane = new ClippingPlane(new Cartesian3(0, 0, 1), -55);
  const collection = new ClippingPlaneCollection({ planes: [clipPlane], edgeColor: Color.CYAN, edgeWidth: 2 });
  tileset.clippingPlanes = collection;
  let offset = 55;
  let angle = 0;
  let disposed = false;
  const origin = Matrix4.getTranslation(tileset.root.transform, new Cartesian3());
  const plane = viewer.entities.add({ position: origin, plane: {
    plane: new Plane(Cartesian3.UNIT_Z, -offset), dimensions: new Cartesian2(185, 185),
    material: Color.CYAN.withAlpha(0.13), outline: true, outlineColor: Color.CYAN,
  } });
  const refresh = (): void => {
    if (disposed || viewer.isDestroyed()) return;
    const radians = CesiumMath.toRadians(angle);
    const normal = new Cartesian3(Math.sin(radians), 0, Math.cos(radians));
    clipPlane.normal = normal; clipPlane.distance = -offset;
    if (plane.plane) plane.plane.plane = new ConstantProperty(new Plane(normal, -offset));
    report(`本地原创 3D Tiles · ${collection.enabled ? "裁剪开启" : "裁剪关闭"} · 平面法线偏转 ${angle}° · 沿法线偏移 ${offset} m；青色矩形为裁剪平面，轮廓显示真实切边。`);
    viewer.scene.requestRender();
  };
  const reset = (): void => focus(viewer, Matrix4.multiplyByPoint(tileset.root.transform, new Cartesian3(0, 0, 50), new Cartesian3()), 350, -0.55);
  const removeError = tileset.tileFailed.addEventListener((error: { message: string }): void => { if (!disposed && !viewer.isDestroyed()) report(`本地模型内容加载失败：${error.message}`); });
  refresh(); reset();
  return { actions: [
    { label: "裁剪开关", run: (): void => { if (disposed || viewer.isDestroyed()) return; collection.enabled = !collection.enabled; plane.show = collection.enabled; refresh(); } },
    { label: "显示 / 隐藏平面", run: (): void => { if (disposed || viewer.isDestroyed()) return; plane.show = !plane.show; viewer.scene.requestRender(); } },
    { label: "重置视角", run: reset },
  ], sliders: [
    { id: "tile-clip-offset", label: "平面偏移", min: -100, max: 140, step: 1, value: 55, unit: "m", onChange: (value: number): void => { offset = value; refresh(); } },
    { id: "tile-clip-angle", label: "法线偏转", min: 0, max: 180, step: 1, value: 0, unit: "°", onChange: (value: number): void => { angle = value; refresh(); } },
  ], dispose: (): void => {
    if (disposed) return; disposed = true; removeError();
    removeEntities(viewer, [plane]);
    if (!viewer.isDestroyed()) viewer.scene.primitives.remove(tileset);
    if (!tileset.isDestroyed()) tileset.destroy();
    if (!collection.isDestroyed()) collection.destroy();
  } };
}

/** 分派本地分析与空间特效；这里只组合会话，不接管各模块的资源所有权。 */
export async function setupAnalysisExample(id: string, viewer: Viewer, report: Reporter): Promise<ExampleSession> {
  if (id === "terrain-profile" || id === "terrain-clamp" || id === "sightline") return setupTerrainAnalysis(id, viewer, report);
  if (id === "buffer") return setupBuffer(viewer, report);
  if (id === "shadows") return setupShadows(viewer, report);
  if (id === "weather") return setupWeather(viewer, report);
  if (id === "tiles-clipping") return setupTilesClipping(viewer, report);
  if (["satellite", "sensors", "water", "underground", "atmosphere"].includes(id)) return setupSpatialEffect(id, viewer, report);
  throw new Error(`未知分析示例：${id}`);
}
