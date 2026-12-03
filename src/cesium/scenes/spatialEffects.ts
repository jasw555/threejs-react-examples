import {
  ArcType, Cartesian2, Cartesian3, Color, ConstantPositionProperty, ConstantProperty,
  HeadingPitchRange, JulianDate, Material, MaterialAppearance, Math as CesiumMath,
  Matrix4, GeometryInstance, PolylineCollection, Primitive, Quaternion,
  Rectangle, RectangleGeometry, Transforms, type Entity, type Viewer,
} from "cesium";
import { demoOrbitState } from "../orbitMath";
import type { ExampleSession } from "../types";

type Reporter = (message: string) => void;

function focus(viewer: Viewer, target: Cartesian3, range: number, pitch = -0.65): void {
  if (viewer.isDestroyed()) return;
  viewer.camera.lookAt(target, new HeadingPitchRange(0.2, pitch, range));
  viewer.camera.lookAtTransform(Matrix4.IDENTITY);
  viewer.scene.requestRender();
}

function clear(viewer: Viewer, entities: Entity[]): void {
  if (!viewer.isDestroyed()) {
    entities.forEach((entity: Entity): void => { viewer.entities.remove(entity); });
    viewer.scene.requestRender();
  }
  entities.length = 0;
}

function globeView(viewer: Viewer): void {
  if (viewer.isDestroyed()) return;
  viewer.camera.setView({ destination: Cartesian3.fromDegrees(114, 26, 18_000_000), orientation: { heading: 0, pitch: -CesiumMath.PI_OVER_TWO, roll: 0 } });
  viewer.scene.requestRender();
}

/** 连续位置逐帧更新，未来一圈轨迹每 60 模拟秒重建一次，避免每帧生成数百采样点。 */
function setupSatellite(viewer: Viewer, report: Reporter): ExampleSession {
  const lines = new PolylineCollection();
  viewer.scene.primitives.add(lines);
  let elapsed = 0;
  let speed = 100;
  let altitude = 700_000;
  let running = true;
  let following = false;
  let disposed = false;
  let previous = performance.now();
  let lastTrack = -Infinity;
  const initial = demoOrbitState(0, altitude);
  const satellite = viewer.entities.add({ position: initial.position, point: { pixelSize: 11, color: Color.WHITE, outlineColor: Color.CYAN, outlineWidth: 3 }, label: { text: "演示卫星", font: "14px sans-serif", pixelOffset: new Cartesian2(0, -23) } });
  const projection = viewer.entities.add({ position: initial.ground, point: { pixelSize: 9, color: Color.ORANGE }, label: { text: "地面投影", font: "12px sans-serif", pixelOffset: new Cartesian2(0, -21) } });
  const connector = lines.add({ positions: [initial.position, initial.ground], width: 1, material: Material.fromType("Color", { color: Color.WHITE.withAlpha(0.35) }) });
  const orbit = lines.add({ positions: [initial.position, initial.position], width: 2, material: Material.fromType("Color", { color: Color.CYAN.withAlpha(0.8) }) });
  const groundTrack = lines.add({ positions: [initial.ground, initial.ground], width: 2, material: Material.fromType("Color", { color: Color.ORANGE.withAlpha(0.7) }) });
  const update = (): void => {
    if (disposed || viewer.isDestroyed()) return;
    const state = demoOrbitState(elapsed, altitude);
    satellite.position = new ConstantPositionProperty(state.position);
    projection.position = new ConstantPositionProperty(state.ground);
    connector.positions = [state.position, state.ground];
    if (elapsed - lastTrack > 60 || elapsed < lastTrack) {
      // 地面轨迹使用足够密的顶点，避免长弦穿入椭球而被遮挡。
      const states = Array.from({ length: 721 }, (_: unknown, index: number) => demoOrbitState(elapsed + state.period * index / 720, altitude));
      orbit.positions = states.map((point): Cartesian3 => point.position);
      groundTrack.positions = states.map((point): Cartesian3 => Cartesian3.multiplyByScalar(point.ground, 1.00002, new Cartesian3()));
      lastTrack = elapsed;
    }
    if (following) focus(viewer, state.position, 2_200_000, -0.7);
    viewer.scene.requestRender();
  };
  const status = (): void => report(`合成 55° 倾角圆轨道 · 标称高度 ${altitude / 1000} km · 周期 ${(demoOrbitState(0, altitude).period / 60).toFixed(1)} min · ${speed}×。青线为未来一圈轨道、橙线为地面投影；考虑匀速地球自转，非真实卫星轨道预报。`);
  const removeFrame = viewer.scene.preUpdate.addEventListener((): void => {
    if (disposed || viewer.isDestroyed()) return;
    const now = performance.now(); const delta = Math.min((now - previous) / 1000, 0.1); previous = now;
    if (running) { elapsed += delta * speed; update(); }
  });
  update(); globeView(viewer); status();
  return { actions: [
    { label: "暂停 / 继续", run: (): void => { if (disposed) return; running = !running; previous = performance.now(); report(running ? "演示轨道已继续。" : "卫星与地面投影已暂停。"); } },
    { label: "跟随 / 全球", run: (): void => { if (disposed || viewer.isDestroyed()) return; following = !following; if (following) update(); else globeView(viewer); } },
    { label: "从头演示", run: (): void => { elapsed = 0; lastTrack = -Infinity; update(); } },
  ], sliders: [
    { id: "orbit-speed", label: "时间倍率", min: 20, max: 300, step: 10, value: 100, unit: "×", onChange: (value: number): void => { speed = value; status(); } },
    { id: "orbit-altitude", label: "标称轨道高度", min: 400, max: 1500, step: 50, value: 700, unit: "km", onChange: (value: number): void => { altitude = value * 1000; lastTrack = -Infinity; update(); status(); } },
  ], dispose: (): void => {
    if (disposed) return; disposed = true; removeFrame();
    clear(viewer, [satellite, projection]);
    if (!viewer.isDestroyed()) viewer.scene.primitives.remove(lines);
    if (!lines.isDestroyed()) lines.destroy();
  } };
}

/**
 * 方位/俯仰先得到 ENU 方向，再转为 ECEF。Cesium 圆柱沿局部 Z 轴，
 * 因此把 +Z 指向射线反向，使 topRadius=0 的锥尖始终留在传感器顶点。
 */
function setupSensors(viewer: Viewer, report: Reporter): ExampleSession {
  const origin = Cartesian3.fromDegrees(114.3, 30.59);
  const frame = Transforms.eastNorthUpToFixedFrame(origin);
  const apex = Matrix4.multiplyByPoint(frame, new Cartesian3(0, 0, 3500), new Cartesian3());
  let heading = 40;
  let pitch = -65;
  let range = 5500;
  let scanning = false;
  let disposed = false;
  let previous = performance.now();
  const originalDepth = viewer.scene.globe.depthTestAgainstTerrain;
  viewer.scene.globe.depthTestAgainstTerrain = true;
  const cone = viewer.entities.add({ cylinder: { length: range, topRadius: 0, bottomRadius: range * Math.tan(CesiumMath.toRadians(18)), material: Color.CYAN.withAlpha(0.18), outline: true, outlineColor: Color.CYAN.withAlpha(0.7), numberOfVerticalLines: 12 } });
  const axis = viewer.entities.add({ polyline: { positions: [apex, origin], width: 2, arcType: ArcType.NONE, material: Color.ORANGE } });
  const source = viewer.entities.add({ position: apex, point: { pixelSize: 12, color: Color.WHITE, outlineColor: Color.CYAN, outlineWidth: 2 }, label: { text: "传感器 · 离地 3500 m", font: "13px sans-serif", pixelOffset: new Cartesian2(0, -22) } });
  const update = (): void => {
    if (disposed || viewer.isDestroyed()) return;
    const h = CesiumMath.toRadians(heading); const p = CesiumMath.toRadians(pitch);
    const direction = Matrix4.multiplyByPointAsVector(frame, new Cartesian3(Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)), new Cartesian3());
    const center = Cartesian3.add(apex, Cartesian3.multiplyByScalar(direction, range / 2, new Cartesian3()), new Cartesian3());
    const z = Cartesian3.negate(direction, new Cartesian3());
    const rotationAxis = Cartesian3.cross(Cartesian3.UNIT_Z, z, new Cartesian3());
    const angle = Math.acos(CesiumMath.clamp(z.z, -1, 1));
    if (Cartesian3.magnitudeSquared(rotationAxis) < 1e-12) Cartesian3.clone(Cartesian3.UNIT_X, rotationAxis);
    else Cartesian3.normalize(rotationAxis, rotationAxis);
    cone.position = new ConstantPositionProperty(center);
    cone.orientation = new ConstantProperty(Quaternion.fromAxisAngle(rotationAxis, angle));
    if (cone.cylinder) { cone.cylinder.length = new ConstantProperty(range); cone.cylinder.bottomRadius = new ConstantProperty(range * Math.tan(CesiumMath.toRadians(18))); }
    if (axis.polyline) axis.polyline.positions = new ConstantProperty([apex, Cartesian3.add(apex, Cartesian3.multiplyByScalar(direction, range, new Cartesian3()), new Cartesian3())]);
    viewer.scene.requestRender();
  };
  const status = (): void => report(`原生圆锥传感器 · 视场角 36° · 方位 ${heading.toFixed(0)}° · 俯仰 ${pitch}° · 量程 ${range} m。圆锥表示视场体积，地下部分被地球遮挡；不包含地形可视域分析。`);
  const removeFrame = viewer.scene.preUpdate.addEventListener((): void => {
    if (disposed || viewer.isDestroyed()) return;
    const now = performance.now(); const delta = Math.min((now - previous) / 1000, 0.1); previous = now;
    if (scanning) { heading = (heading + delta * 12) % 360; update(); }
  });
  update(); status(); focus(viewer, origin, 15_000, -0.62);
  return { actions: [
    { label: "开始 / 停止扫描", run: (): void => { scanning = !scanning; previous = performance.now(); report(scanning ? "传感器正在绕方位角扫描。" : "方位扫描已停止。"); } },
    { label: "重置视角", run: (): void => focus(viewer, origin, 15_000, -0.62) },
  ], sliders: [
    { id: "sensor-heading", label: "方位角", min: 0, max: 360, step: 1, value: 40, unit: "°", onChange: (value: number): void => { heading = value; scanning = false; update(); status(); } },
    { id: "sensor-pitch", label: "俯仰角", min: -90, max: -15, step: 1, value: -65, unit: "°", onChange: (value: number): void => { pitch = value; update(); status(); } },
    { id: "sensor-range", label: "量程", min: 1000, max: 12_000, step: 250, value: 5500, unit: "m", onChange: (value: number): void => { range = value; update(); status(); } },
  ], dispose: (): void => {
    if (disposed) return; disposed = true; removeFrame();
    if (!viewer.isDestroyed()) viewer.scene.globe.depthTestAgainstTerrain = originalDepth;
    clear(viewer, [cone, axis, source]);
  } };
}

/**
 * 原生 Water 使用法线纹理和帧计数表现波动，不修改水面几何。
 * ALL 顶点格式包含切线/副切线；Primitive 只拥有几何，Material 与水纹纹理须单独销毁。
 */
function setupWater(viewer: Viewer, report: Reporter): ExampleSession {
  const scene = viewer.scene;
  const originalRender = scene.requestRenderMode;
  const material = Material.fromType("Water", {
    normalMap: `${import.meta.env.BASE_URL}cesium/Assets/Textures/waterNormals.jpg`,
    baseWaterColor: Color.fromCssColorString("#146682"), blendColor: Color.fromCssColorString("#184c65"),
    frequency: 18, amplitude: 3, animationSpeed: 0.012, specularIntensity: 0.85,
  });
  const coordinates = Rectangle.fromDegrees(114.282, 30.578, 114.322, 30.604);
  const water = new Primitive({ geometryInstances: new GeometryInstance({ geometry: new RectangleGeometry({ rectangle: coordinates, height: 25, vertexFormat: MaterialAppearance.MaterialSupport.ALL.vertexFormat }) }), appearance: new MaterialAppearance({ material, materialSupport: MaterialAppearance.MaterialSupport.ALL, faceForward: true, translucent: false }), asynchronous: false });
  scene.primitives.add(water);
  scene.requestRenderMode = false;
  const shore = viewer.entities.add({ rectangle: { coordinates, height: 26, fill: false, outline: true, outlineColor: Color.fromCssColorString("#c6c1a0") } });
  const focusWater = (): void => focus(viewer, Cartesian3.fromDegrees(114.302, 30.591, 25), 5100, -0.4);
  focusWater();
  report("原生 Water 材质 · 使用 Cesium 自带本地水法线纹理。波纹改变表面法线与高光，不改变几何高度，也不模拟真实水动力。");
  let disposed = false;
  const update = (name: "amplitude" | "frequency" | "animationSpeed", value: number): void => {
    if (disposed || viewer.isDestroyed()) return;
    material.uniforms[name] = value; scene.requestRender();
  };
  return { actions: [{ label: "重置视角", run: focusWater }], sliders: [
    { id: "water-amplitude", label: "法线波幅", min: 0.5, max: 8, step: 0.25, value: 3, unit: "×", onChange: (value: number): void => update("amplitude", value) },
    { id: "water-frequency", label: "波纹密度", min: 3, max: 60, step: 1, value: 18, unit: "×", onChange: (value: number): void => update("frequency", value) },
    { id: "water-speed", label: "波动速度", min: 0.2, max: 3, step: 0.1, value: 1, unit: "×", onChange: (value: number): void => update("animationSpeed", value * 0.012) },
  ], dispose: (): void => {
    if (disposed) return; disposed = true;
    if (!viewer.isDestroyed()) { scene.requestRenderMode = originalRender; scene.primitives.remove(water); }
    if (!water.isDestroyed()) water.destroy();
    if (!material.isDestroyed()) material.destroy();
    clear(viewer, [shore]);
  } };
}

/** 管道截面沿三维路径扫掠；负高程表达埋深，透明地球和相机碰撞开关均限定在本会话。 */
function setupUnderground(viewer: Viewer, report: Reporter): ExampleSession {
  const globe = viewer.scene.globe;
  const translucency = globe.translucency;
  const controller = viewer.scene.screenSpaceCameraController;
  const original = { enabled: translucency.enabled, front: translucency.frontFaceAlpha, back: translucency.backFaceAlpha, collision: controller.enableCollisionDetection, depth: globe.depthTestAgainstTerrain };
  translucency.enabled = true; translucency.frontFaceAlpha = 0.3; translucency.backFaceAlpha = 0.3;
  controller.enableCollisionDetection = false; globe.depthTestAgainstTerrain = true;
  const center = Cartesian3.fromDegrees(114.3, 30.59);
  const frame = Transforms.eastNorthUpToFixedFrame(center);
  const position = (x: number, y: number, z: number): Cartesian3 => Matrix4.multiplyByPoint(frame, new Cartesian3(x, y, z), new Cartesian3());
  const shape = Array.from({ length: 17 }, (_: unknown, index: number): Cartesian2 => new Cartesian2(Math.cos(index / 16 * CesiumMath.TWO_PI) * 9, Math.sin(index / 16 * CesiumMath.TWO_PI) * 9));
  const groups: { category: "water" | "power"; entities: Entity[] }[] = [];
  for (let index = 0; index < 5; index += 1) {
    const category = index < 3 ? "water" : "power";
    const depth = category === "water" ? -80 : -140;
    const color = category === "water" ? Color.CYAN : Color.ORANGE;
    const positions = index < 3
      ? [position(-620, -400 + index * 350, depth), position(0, -400 + index * 350, depth), position(580, -200 + index * 350, depth)]
      : [position(-330 + (index - 3) * 650, -650, depth), position(-330 + (index - 3) * 650, 620, depth)];
    const entities = [viewer.entities.add({ polylineVolume: { positions, shape, material: color, outline: true, outlineColor: color.withAlpha(0.5) } })];
    positions.forEach((point: Cartesian3, node: number): void => { entities.push(viewer.entities.add({ position: point,
      ellipsoid: { radii: new Cartesian3(16, 16, 16), material: color }, label: { text: `${category === "water" ? "供水" : "电力"}${index + 1}-${node + 1} · ${depth} m`, font: "11px sans-serif", pixelOffset: new Cartesian2(0, -20), disableDepthTestDistance: Infinity },
    })); });
    groups.push({ category, entities });
  }
  let disposed = false;
  const filter = (category: "water" | "power" | "all"): void => {
    if (disposed || viewer.isDestroyed()) return;
    groups.forEach((group): void => group.entities.forEach((entity: Entity): void => { entity.show = category === "all" || category === group.category; }));
    viewer.scene.requestRender();
    report(`${category === "all" ? "全部管线" : category === "water" ? "供水管线" : "电力管线"} · 合成地下管网；青色 -80 m、橙色 -140 m。原生管线体与节点通过透明地球显示，深度仅为演示值。`);
  };
  filter("all"); focus(viewer, position(0, 0, -80), 2300, -0.6);
  return { actions: [
    { label: "全部管线", run: (): void => filter("all") }, { label: "供水管线", run: (): void => filter("water") }, { label: "电力管线", run: (): void => filter("power") },
    { label: "地下视角", run: (): void => focus(viewer, position(0, 0, -110), 700, -0.08) },
    { label: "地上总览", run: (): void => focus(viewer, center, 2300, -0.6) },
  ], sliders: [{ id: "ground-alpha", label: "地表不透明度", min: 0.05, max: 1, step: 0.05, value: 0.3, onChange: (value: number): void => { if (disposed || viewer.isDestroyed()) return; translucency.frontFaceAlpha = value; translucency.backFaceAlpha = value; viewer.scene.requestRender(); } }], dispose: (): void => {
    if (disposed) return; disposed = true;
    if (!viewer.isDestroyed()) {
      translucency.enabled = original.enabled; translucency.frontFaceAlpha = original.front; translucency.backFaceAlpha = original.back;
      controller.enableCollisionDetection = original.collision; globe.depthTestAgainstTerrain = original.depth;
    }
    clear(viewer, groups.flatMap((group): Entity[] => group.entities));
  } };
}

/** 分别控制天空大气、地表散射与雾，使用 UTC 时刻；这些全局环境参数退出时必须恢复。 */
function setupAtmosphere(viewer: Viewer, report: Reporter): ExampleSession {
  const scene = viewer.scene; const globe = scene.globe; const sky = scene.skyAtmosphere;
  const original = { skyShow: sky?.show, ground: globe.showGroundAtmosphere, lighting: globe.enableLighting,
    fog: scene.fog.enabled, density: scene.fog.density, globeLight: globe.atmosphereLightIntensity,
    skyLight: sky?.atmosphereLightIntensity, time: JulianDate.clone(viewer.clock.currentTime), animate: viewer.clock.shouldAnimate };
  globe.enableLighting = true; globe.showGroundAtmosphere = true;
  if (sky) sky.show = true;
  scene.fog.enabled = true;
  scene.fog.density = 0.0002;
  globe.atmosphereLightIntensity = 10;
  if (sky) sky.atmosphereLightIntensity = 10;
  viewer.clock.shouldAnimate = false;
  const day = JulianDate.fromIso8601("2026-06-21T00:00:00Z");
  viewer.clock.currentTime = JulianDate.addHours(day, 8, new JulianDate());
  let disposed = false;
  const refresh = (): void => { if (!disposed && !viewer.isDestroyed()) viewer.scene.requestRender(); };
  globeView(viewer);
  report("真实大气散射、雾和地球光照参数。全球视角观察昼夜分界与大气边缘，近地视角观察雾；时间以 UTC 表示。");
  return { actions: [
    { label: "大气开关", run: (): void => { if (disposed || viewer.isDestroyed()) return; globe.showGroundAtmosphere = !globe.showGroundAtmosphere; if (sky) sky.show = globe.showGroundAtmosphere; refresh(); } },
    { label: "地球光照开关", run: (): void => { if (disposed || viewer.isDestroyed()) return; globe.enableLighting = !globe.enableLighting; refresh(); } },
    { label: "雾开关", run: (): void => { if (disposed || viewer.isDestroyed()) return; scene.fog.enabled = !scene.fog.enabled; refresh(); } },
    { label: "近地雾景", run: (): void => focus(viewer, Cartesian3.fromDegrees(114.3, 30.59), 95_000, -0.14) },
    { label: "全球视角", run: (): void => globeView(viewer) },
  ], sliders: [
    { id: "atmosphere-hour", label: "UTC 时刻", min: 0, max: 24, step: 0.5, value: 8, unit: "h", onChange: (value: number): void => { if (disposed || viewer.isDestroyed()) return; viewer.clock.currentTime = JulianDate.addHours(day, value, new JulianDate()); refresh(); } },
    { id: "fog-density", label: "雾密度", min: 0, max: 3, step: 0.1, value: 1, unit: "×", onChange: (value: number): void => { if (disposed || viewer.isDestroyed()) return; scene.fog.density = 0.0002 * value; refresh(); } },
    { id: "atmosphere-light", label: "散射光强", min: 2, max: 30, step: 1, value: 10, unit: "×", onChange: (value: number): void => { if (disposed || viewer.isDestroyed()) return; globe.atmosphereLightIntensity = value; if (sky) sky.atmosphereLightIntensity = value; refresh(); } },
  ], dispose: (): void => {
    if (disposed) return; disposed = true;
    if (viewer.isDestroyed()) return;
    if (sky && original.skyShow !== undefined) sky.show = original.skyShow;
    if (sky && original.skyLight !== undefined) sky.atmosphereLightIntensity = original.skyLight;
    globe.showGroundAtmosphere = original.ground; globe.enableLighting = original.lighting; globe.atmosphereLightIntensity = original.globeLight;
    scene.fog.enabled = original.fog; scene.fog.density = original.density;
    viewer.clock.currentTime = original.time; viewer.clock.shouldAnimate = original.animate; scene.requestRender();
  } };
}

/** 每个效果返回独立控制会话；动画回调不触碰已销毁的 Viewer。 */
export function setupSpatialEffect(id: string, viewer: Viewer, report: Reporter): ExampleSession {
  if (id === "satellite") return setupSatellite(viewer, report);
  if (id === "sensors") return setupSensors(viewer, report);
  if (id === "water") return setupWater(viewer, report);
  if (id === "underground") return setupUnderground(viewer, report);
  if (id === "atmosphere") return setupAtmosphere(viewer, report);
  throw new Error(`未知空间效果：${id}`);
}
