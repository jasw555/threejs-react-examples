import {
  BillboardCollection,
  Cartesian2,
  Cartesian3,
  Cartographic,
  Color,
  HeadingPitchRange,
  LabelStyle,
  Material,
  Math as CesiumMath,
  Matrix4,
  NearFarScalar,
  PointPrimitiveCollection,
  PolylineCollection,
  Transforms,
  type Billboard,
  type Entity,
  type ImageryLayer,
  type PointPrimitive,
  type Viewer,
} from "cesium";
import { advanceFlylineTime, createFlylineRoute, flylineProgress, interpolateFlyline } from "../flylineMath.ts";
import { DEMO_CITIES, type DemoCity } from "../sampleData.ts";
import type { ExampleSession } from "../types";

interface TrailUniforms {
  head: number;
  tailLength: number;
  intensity: number;
}

interface FlightRoute {
  positions: Cartesian3[];
  uniforms: TrailUniforms;
  glow: Billboard;
  core: PointPrimitive;
  position: Cartesian3;
  color: Color;
  phase: number;
  duration: number;
}

interface CityGlow {
  billboard: Billboard;
  phase: number;
}

interface ImagerySettings {
  layer: ImageryLayer;
  brightness: number;
  contrast: number;
  saturation: number;
  gamma: number;
}

const COLORS = ["#66e6e0", "#72bded", "#84d8ec", "#e1b887", "#70cabe"];

// s 控制沿线尾迹，t 控制横向光晕；尾巴收细并衰减，亮头保留细白芯。
const TRAIL_SHADER = `
czm_material czm_getMaterial(czm_materialInput materialInput)
{
    czm_material material = czm_getDefaultMaterial(materialInput);
    float lag = head - materialInput.st.s;
    float remaining = clamp(1.0 - lag / tailLength, 0.0, 1.0);
    float visible = step(0.0, lag) * step(lag, tailLength);
    float tail = pow(remaining, 1.7);
    float taper = mix(0.18, 1.0, pow(remaining, 0.6));
    float across = abs(materialInput.st.t - 0.5) * 2.0 / taper;
    float core = exp(-across * across * 92.0);
    float halo = exp(-across * across * 5.5);
    float headLight = exp(-lag * lag * 9000.0);
    vec3 tint = mix(color.rgb, vec3(0.92, 1.0, 1.0), core * 0.72 + headLight * 0.2);
    material.diffuse = vec3(0.0);
    material.emission = tint * (0.85 + intensity * 0.4 + headLight * 0.55);
    material.alpha = min(1.0, visible * tail * (core * 0.9 + halo * 0.48) * intensity) * color.a;
    return material;
}`;

function isTrailUniforms(value: unknown): value is TrailUniforms {
  return typeof value === "object" && value !== null
    && "head" in value && typeof value.head === "number"
    && "tailLength" in value && typeof value.tailLength === "number"
    && "intensity" in value && typeof value.intensity === "number";
}

function createTrail(color: Color): { material: Material; uniforms: TrailUniforms } {
  const material = new Material({
    strict: true,
    translucent: true,
    fabric: { type: "WebGLMigrationTrail", uniforms: { color, head: 0, tailLength: 0.32, intensity: 1.25 }, source: TRAIL_SHADER },
  });
  const uniforms: unknown = material.uniforms;
  if (!isTrailUniforms(uniforms)) {
    material.destroy();
    throw new Error("飞线材质参数初始化失败。");
  }
  return { material, uniforms };
}

/** 单张径向渐变纹理由所有光晕共享，没有外部图片请求。 */
function createGlowTexture(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法创建飞线光晕纹理。");
  const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.09, "rgba(255,255,255,0.96)");
  gradient.addColorStop(0.24, "rgba(255,255,255,0.4)");
  gradient.addColorStop(0.52, "rgba(255,255,255,0.12)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 96, 96);
  return canvas;
}

function addCityRing(lines: PolylineCollection, city: DemoCity, radius: number, color: Color): void {
  const transform = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(city.longitude, city.latitude, 6000));
  const positions = Array.from({ length: 81 }, (_: unknown, index: number): Cartesian3 => {
    const angle = index / 80 * CesiumMath.TWO_PI;
    return Matrix4.multiplyByPoint(transform, new Cartesian3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0), new Cartesian3());
  });
  lines.add({ positions, width: 1.1, material: Material.fromType("Color", { color }) });
}

function setDarkBasemap(viewer: Viewer): () => void {
  const scene = viewer.scene;
  const background = Color.clone(scene.backgroundColor);
  const baseColor = Color.clone(scene.globe.baseColor);
  const lighting = scene.globe.enableLighting;
  const imagery: ImagerySettings[] = [];
  for (let index = 0; index < viewer.imageryLayers.length; index += 1) {
    const layer = viewer.imageryLayers.get(index);
    imagery.push({ layer, brightness: layer.brightness, contrast: layer.contrast, saturation: layer.saturation, gamma: layer.gamma });
    layer.brightness = 0.24;
    layer.contrast = 1.15;
    layer.saturation = 0.13;
    layer.gamma = 0.85;
  }
  scene.backgroundColor = Color.fromCssColorString("#030913");
  scene.globe.baseColor = Color.fromCssColorString("#071424");
  scene.globe.enableLighting = false;
  return (): void => {
    if (viewer.isDestroyed()) return;
    scene.backgroundColor = background;
    scene.globe.baseColor = baseColor;
    scene.globe.enableLighting = lighting;
    imagery.forEach((settings: ImagerySettings): void => {
      if (settings.layer.isDestroyed()) return;
      settings.layer.brightness = settings.brightness;
      settings.layer.contrast = settings.contrast;
      settings.layer.saturation = settings.saturation;
      settings.layer.gamma = settings.gamma;
    });
  };
}

/**
 * 轨迹先按弧长等分，保证 Cesium 按顶点索引产生的 s 坐标与 CPU 光点进度一致。
 * 每帧只更新累计时间、uniform 和点位置；暂停时保留相位并停止额外请求渲染。
 * 各折线独占 Material，由 PolylineCollection 销毁；光晕共享集合内部的一张纹理图集。
 */
export function setupFlylines(viewer: Viewer, report: (message: string) => void): ExampleSession {
  const scene = viewer.scene;
  const lines = new PolylineCollection();
  const glows = new BillboardCollection({ scene });
  const cores = new PointPrimitiveCollection();
  scene.primitives.add(lines);
  scene.primitives.add(glows);
  scene.primitives.add(cores);
  const restoreBasemap = setDarkBasemap(viewer);
  const glowTexture = createGlowTexture();
  const labels: Entity[] = [];
  const cityGlows: CityGlow[] = [];
  const routes: FlightRoute[] = [];
  const origin = DEMO_CITIES[0];
  let speed = 1;
  let intensity = 1.25;
  let elapsed = 0;
  let paused = false;
  let disposed = false;
  let previousFrame = performance.now();

  DEMO_CITIES.forEach((city: DemoCity, index: number): void => {
    const color = Color.fromCssColorString(index === 0 ? "#8ef3e7" : COLORS[index - 1]);
    const position = Cartesian3.fromDegrees(city.longitude, city.latitude, 6000);
    addCityRing(lines, city, index === 0 ? 29_000 : 21_000, color.withAlpha(0.55));
    addCityRing(lines, city, index === 0 ? 50_000 : 34_000, color.withAlpha(0.18));
    const cityGlow = glows.add({ position, width: index === 0 ? 65 : 44, height: index === 0 ? 65 : 44, color: color.withAlpha(0.65) });
    cityGlow.setImage("migration-soft-glow", glowTexture);
    cityGlows.push({ billboard: cityGlow, phase: index * 0.8 });
    cores.add({ position, pixelSize: index === 0 ? 5 : 3.5, color: Color.fromCssColorString("#ecfffb") });
    labels.push(viewer.entities.add({
      position,
      label: {
        text: index === 0 ? `${city.name} · 出发地` : city.name,
        font: index === 0 ? "600 15px sans-serif" : "14px sans-serif",
        fillColor: Color.fromCssColorString("#d9eef2"), style: LabelStyle.FILL_AND_OUTLINE,
        outlineColor: Color.fromCssColorString("#03101d"), outlineWidth: 3,
        pixelOffset: new Cartesian2(0, index === 0 ? 27 : 22),
        scaleByDistance: new NearFarScalar(1_000_000, 1.05, 9_000_000, 0.72),
      },
    }));
  });

  DEMO_CITIES.slice(1).forEach((city: DemoCity, index: number): void => {
    const color = Color.fromCssColorString(COLORS[index]);
    const positions = createFlylineRoute(Cartographic.fromDegrees(origin.longitude, origin.latitude), Cartographic.fromDegrees(city.longitude, city.latitude));
    const trail = createTrail(color);
    // 静态细路径与 GPU 尾迹共享采样，动画只更新 uniform 和光点位置。
    lines.add({ positions, width: 1.15, material: Material.fromType("Color", { color: color.withAlpha(0.16) }) });
    lines.add({ positions, width: 15, material: trail.material });
    const headGlow = glows.add({ position: positions[0], width: 31, height: 31, color });
    headGlow.setImage("migration-soft-glow", glowTexture);
    routes.push({
      positions, uniforms: trail.uniforms, color,
      glow: headGlow,
      core: cores.add({ position: positions[0], pixelSize: 3.5, color: Color.fromCssColorString("#f1ffff") }),
      position: new Cartesian3(), phase: 0.12 + index * 0.27, duration: 6.7 + index * 0.42,
    });
  });

  const updateVisuals = (): void => {
    routes.forEach((route: FlightRoute): void => {
      const progress = flylineProgress(elapsed, route.duration, route.phase);
      route.uniforms.head = progress;
      route.uniforms.intensity = intensity;
      interpolateFlyline(route.positions, progress, route.position);
      route.glow.position = route.position;
      route.core.position = route.position;
      const visibility = CesiumMath.clamp(Math.min(progress / 0.015, (1 - progress) / 0.02), 0, 1);
      route.glow.show = visibility > 0;
      route.core.show = visibility > 0;
      route.glow.color = route.color.withAlpha(Math.min(1, intensity * 0.7) * visibility);
      route.core.color = Color.fromCssColorString("#f1ffff").withAlpha(visibility);
      route.glow.scale = 0.8 + intensity * 0.16;
    });
    cityGlows.forEach((glow: CityGlow): void => {
      glow.billboard.scale = 0.92 + (Math.sin(elapsed * 1.6 + glow.phase) + 1) * 0.1;
    });
    scene.requestRender();
  };
  const removeFrameListener = scene.preUpdate.addEventListener((): void => {
    if (disposed || viewer.isDestroyed()) return;
    const now = performance.now();
    elapsed = advanceFlylineTime(elapsed, (now - previousFrame) / 1000, speed, paused);
    previousFrame = now;
    if (!paused) updateVisuals();
  });
  const resetView = (): void => {
    if (disposed || viewer.isDestroyed()) return;
    viewer.camera.lookAt(Cartesian3.fromDegrees(113.5, 31.5), new HeadingPitchRange(CesiumMath.toRadians(-8), CesiumMath.toRadians(-63), 3_700_000));
    viewer.camera.lookAtTransform(Matrix4.IDENTITY);
    scene.requestRender();
  };
  const status = (): void => report(`武汉出发 · 5 条演示迁徙航线 · ${paused ? "已暂停" : "流动中"} · ${speed.toFixed(1)}×；拖拽观察弧线，滚轮缩放。`);
  updateVisuals();
  resetView();
  status();

  return {
    actions: [
      { label: "暂停 / 继续", run: (): void => { if (disposed || viewer.isDestroyed()) return; paused = !paused; previousFrame = performance.now(); scene.requestRender(); status(); } },
      { label: "重置视角", run: resetView },
    ],
    sliders: [
      { id: "speed", label: "流动速度", min: 0.2, max: 3, step: 0.1, value: 1, unit: "×", onChange: (value: number): void => { if (disposed || viewer.isDestroyed()) return; speed = value; status(); } },
      { id: "tail-length", label: "渐变尾长", min: 12, max: 50, step: 1, value: 32, unit: "%", onChange: (value: number): void => {
        if (disposed || viewer.isDestroyed()) return;
        routes.forEach((route: FlightRoute): void => { route.uniforms.tailLength = value / 100; });
        scene.requestRender();
      } },
      { id: "intensity", label: "发光强度", min: 0.5, max: 2, step: 0.05, value: 1.25, unit: "×", onChange: (value: number): void => {
        if (disposed || viewer.isDestroyed()) return;
        intensity = value; updateVisuals();
      } },
    ],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      removeFrameListener();
      if (!viewer.isDestroyed()) {
        labels.forEach((label: Entity): void => { viewer.entities.remove(label); });
        scene.primitives.remove(lines);
        scene.primitives.remove(glows);
        scene.primitives.remove(cores);
        restoreBasemap();
        scene.requestRender();
      }
      // PolylineCollection 自身拥有每条线的 Material；销毁集合同时释放材质。
      if (!lines.isDestroyed()) lines.destroy();
      if (!glows.isDestroyed()) glows.destroy();
      if (!cores.isDestroyed()) cores.destroy();
      routes.length = 0;
      labels.length = 0;
      cityGlows.length = 0;
    },
  };
}
