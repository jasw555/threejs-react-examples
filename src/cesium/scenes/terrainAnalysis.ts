import {
  ArcType, Cartesian2, Cartesian3, Cartographic, Color,
  ConstantProperty, EllipsoidGeodesic, HeadingPitchRange, HeightReference, JulianDate,
  LabelStyle, Material, Matrix4, type Entity, type Viewer,
} from "cesium";
import {
  assessSightline, createDemoTerrain, PROFILE_END, PROFILE_START,
  sampleDemoTerrain, terrainTransect, TERRAIN_SAMPLE_LEVEL,
} from "../terrainData";
import type { ExampleSession } from "../types";

type Reporter = (message: string) => void;
const PROFILE_DISPLAY_OFFSET = 80;

// Heightmap 不提供顶点法线，通过片元位置导数计算坡面明暗，并绘制 200 m 等高线。
const TERRAIN_RELIEF_SHADER = `
uniform sampler2D image;
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  float height = materialInput.height;
  vec3 ramp = czm_gammaCorrect(texture(image, vec2(clamp((height - 80.0) / 3320.0, 0.0, 1.0), 0.5))).rgb;
  vec3 surfaceDirection = normalize(cross(dFdx(materialInput.positionToEyeEC), dFdy(materialInput.positionToEyeEC)));
  if (dot(surfaceDirection, materialInput.positionToEyeEC) < 0.0) surfaceDirection = -surfaceDirection;
  float lighting = 0.35 + 0.65 * max(dot(surfaceDirection, czm_sunDirectionEC), 0.0);
  float contourDistance = abs(fract(height / 200.0 + 0.5) - 0.5) * 200.0;
  float pixelHeight = max(fwidth(height), 0.7);
  float contour = 1.0 - smoothstep(pixelHeight, pixelHeight * 2.0, contourDistance);
  material.diffuse = mix(ramp * lighting, ramp * 0.25, contour * 0.42);
  material.alpha = 1.0;
  return material;
}`;

function focusTerrain(viewer: Viewer): void {
  if (viewer.isDestroyed()) return;
  viewer.camera.lookAt(Cartesian3.fromDegrees(111, 30, 1200), new HeadingPitchRange(0.15, -0.6, 56_000));
  viewer.camera.lookAtTransform(Matrix4.IDENTITY);
  viewer.scene.requestRender();
}

/** 共享同一合成 DEM 和昼间高程材质；只保存被修改的 Viewer 状态，释放时逐项恢复。 */
function configureTerrain(viewer: Viewer): { provider: ReturnType<typeof createDemoTerrain>; dispose: () => void } {
  const provider = createDemoTerrain();
  const scene = viewer.scene;
  const globe = scene.globe;
  const original = {
    provider: viewer.terrainProvider, material: globe.material, depth: globe.depthTestAgainstTerrain,
    lighting: globe.enableLighting, error: globe.maximumScreenSpaceError,
    time: JulianDate.clone(viewer.clock.currentTime), animate: viewer.clock.shouldAnimate,
  };
  const ramp = document.createElement("canvas");
  ramp.width = 128; ramp.height = 1;
  const context = ramp.getContext("2d");
  if (!context) throw new Error("无法创建合成地形色带。");
  const gradient = context.createLinearGradient(0, 0, 128, 0);
  ["#173d55", "#288d83", "#9cba7a", "#d3ae79", "#eef2e7"].forEach((color: string, index: number): void => gradient.addColorStop(index / 4, color));
  context.fillStyle = gradient; context.fillRect(0, 0, 128, 1);
  // Fabric 会缓存并深拷贝模板，DOM Canvas 只能在实例创建后赋给 uniform。
  const material = new Material({ fabric: { type: "TerrainRelief", uniforms: { image: Material.DefaultImageId }, source: TERRAIN_RELIEF_SHADER } });
  material.uniforms.image = ramp;
  viewer.terrainProvider = provider;
  globe.material = material;
  globe.depthTestAgainstTerrain = true;
  globe.enableLighting = true;
  globe.maximumScreenSpaceError = 1;
  viewer.clock.currentTime = JulianDate.fromIso8601("2026-06-21T02:00:00Z");
  viewer.clock.shouldAnimate = false;
  let disposed = false;
  scene.requestRender();
  return { provider, dispose: (): void => {
    if (disposed) return; disposed = true;
    if (!viewer.isDestroyed()) {
      viewer.terrainProvider = original.provider;
      globe.material = original.material;
      globe.depthTestAgainstTerrain = original.depth;
      globe.enableLighting = original.lighting;
      globe.maximumScreenSpaceError = original.error;
      viewer.clock.currentTime = original.time;
      viewer.clock.shouldAnimate = original.animate;
      scene.requestRender();
    }
    if (!material.isDestroyed()) material.destroy();
  } };
}

function clear(viewer: Viewer, entities: Entity[]): void {
  if (!viewer.isDestroyed()) entities.forEach((entity: Entity): void => { viewer.entities.remove(entity); });
  entities.length = 0;
}

function marker(viewer: Viewer, position: Cartesian3, name: string, color = Color.CYAN): Entity {
  return viewer.entities.add({ position, point: { pixelSize: 9, color, outlineColor: Color.WHITE, outlineWidth: 1 }, label: {
    text: name, font: "13px sans-serif", style: LabelStyle.FILL_AND_OUTLINE, outlineWidth: 3,
    pixelOffset: new Cartesian2(0, -20), disableDepthTestDistance: Infinity,
  } });
}

/** L12 固定级别采样可重现；图表保留原值，线条的显示抬高与深度失败样式不参与计算。 */
async function setupProfile(viewer: Viewer, report: Reporter): Promise<ExampleSession> {
  const terrain = configureTerrain(viewer);
  let samples: Cartographic[];
  try { samples = await sampleDemoTerrain(terrain.provider, terrainTransect()); }
  catch (error: unknown) { terrain.dispose(); throw error; }
  if (viewer.isDestroyed()) { terrain.dispose(); return {}; }
  const distance = new EllipsoidGeodesic(PROFILE_START, PROFILE_END).surfaceDistance;
  const positions = samples.map((point: Cartographic): Cartesian3 => Cartesian3.fromRadians(point.longitude, point.latitude, point.height + PROFILE_DISPLAY_OFFSET));
  const entities: Entity[] = [viewer.entities.add({ polyline: { positions, width: 4, material: Color.ORANGE, depthFailMaterial: Color.ORANGE.withAlpha(0.4), arcType: ArcType.NONE } })];
  entities.push(marker(viewer, positions[0], "剖面起点 A"), marker(viewer, positions[positions.length - 1], "剖面终点 B"));
  const samplePoints = samples.filter((_: Cartographic, index: number): boolean => index % 8 === 0).map((point: Cartographic): Entity =>
    viewer.entities.add({ position: Cartesian3.fromRadians(point.longitude, point.latitude, point.height + PROFILE_DISPLAY_OFFSET + 5), point: { pixelSize: 5, color: Color.WHITE } }),
  );
  entities.push(...samplePoints);
  focusTerrain(viewer);
  const heights = samples.map((sample: Cartographic): number => sample.height);
  report(`合成 DEM 真实瓦片采样 · L${TERRAIN_SAMPLE_LEVEL} · ${samples.length} 点 · 距离 ${(distance / 1000).toFixed(2)} km · 高程 ${Math.min(...heights).toFixed(0)}–${Math.max(...heights).toFixed(0)} m。剖线显示抬高 ${PROFILE_DISPLAY_OFFSET} m，受山体遮挡段淡色显示，图表仍为采样原值；每 200 m 一条等高线，不代表实测地形。`);
  return {
    chart: { title: "地形剖面 · 合成 DEM 采样", xLabel: "距离 / km", yLabel: "高程 / m", points: samples.map((sample: Cartographic, index: number) => ({ x: distance * index / (samples.length - 1) / 1000, y: sample.height })) },
    actions: [
      { label: "显示 / 隐藏采样点", run: (): void => { if (viewer.isDestroyed()) return; samplePoints.forEach((point: Entity): void => { point.show = !point.show; }); viewer.scene.requestRender(); } },
      { label: "重置视角", run: (): void => focusTerrain(viewer) },
    ],
    dispose: (): void => { clear(viewer, entities); terrain.dispose(); },
  };
}

/** 点的 HeightReference 与折线的 clampToGround 是两条独立贴地路径，切换时须同时更新。 */
async function setupClamp(viewer: Viewer, report: Reporter): Promise<ExampleSession> {
  const terrain = configureTerrain(viewer);
  let samples: Cartographic[];
  try { samples = await sampleDemoTerrain(terrain.provider, terrainTransect(9)); }
  catch (error: unknown) { terrain.dispose(); throw error; }
  if (viewer.isDestroyed()) { terrain.dispose(); return {}; }
  let clamped = true;
  const positions = samples.map((point: Cartographic): Cartesian3 => Cartesian3.fromRadians(point.longitude, point.latitude, 3800));
  const line = viewer.entities.add({ polyline: { positions, clampToGround: true, width: 5, material: Color.CYAN } });
  const markers = positions.map((position: Cartesian3, index: number): Entity => viewer.entities.add({
    position, point: { pixelSize: 11, color: Color.ORANGE, heightReference: HeightReference.CLAMP_TO_GROUND, outlineColor: Color.WHITE, outlineWidth: 2 },
    label: { text: `贴地点 ${index + 1}`, font: "12px sans-serif", heightReference: HeightReference.CLAMP_TO_GROUND, pixelOffset: new Cartesian2(0, -22), disableDepthTestDistance: Infinity },
  }));
  const entities = [line, ...markers];
  const status = (): void => report(clamped
    ? "实体点使用 CLAMP_TO_GROUND，折线使用 clampToGround；当前贴合合成山地。切换可比较固定 3800 m 高程。"
    : "当前为固定椭球高程 3800 m，点与线均悬空；再次切换恢复真实地形贴合。地形为合成 DEM。");
  focusTerrain(viewer); status();
  return { actions: [
    { label: "切换贴地 / 固定高程", run: (): void => {
      if (viewer.isDestroyed()) return;
      clamped = !clamped;
      if (line.polyline) line.polyline.clampToGround = new ConstantProperty(clamped);
      markers.forEach((entity: Entity): void => {
        const reference = new ConstantProperty(clamped ? HeightReference.CLAMP_TO_GROUND : HeightReference.NONE);
        if (entity.point) entity.point.heightReference = reference;
        if (entity.label) entity.label.heightReference = reference;
      });
      status(); viewer.scene.requestRender();
    } }, { label: "重置视角", run: (): void => focusTerrain(viewer) },
  ], dispose: (): void => { clear(viewer, entities); terrain.dispose(); } };
}

/**
 * 在 ECEF 中连两端的直线，再把每个采样位置转回经纬度与椭球高程比较地形净空。
 * generation 丢弃连续拖动控件产生的旧结果；它是离散通视，不是地表测地线或完整可视域。
 */
async function setupSightline(viewer: Viewer, report: Reporter): Promise<ExampleSession> {
  const terrain = configureTerrain(viewer);
  let ends: Cartographic[];
  try { ends = await sampleDemoTerrain(terrain.provider, [PROFILE_START, PROFILE_END]); }
  catch (error: unknown) { terrain.dispose(); throw error; }
  if (viewer.isDestroyed()) { terrain.dispose(); return {}; }
  const entities: Entity[] = [];
  let observerHeight = 150;
  let targetHeight = 150;
  let generation = 0;
  let disposed = false;
  const recompute = async (): Promise<void> => {
    const request = ++generation;
    const start = Cartesian3.fromRadians(ends[0].longitude, ends[0].latitude, ends[0].height + observerHeight);
    const end = Cartesian3.fromRadians(ends[1].longitude, ends[1].latitude, ends[1].height + targetHeight);
    const ray = Array.from({ length: 129 }, (_: unknown, index: number): Cartesian3 => Cartesian3.lerp(start, end, index / 128, new Cartesian3()));
    const rayLocations = ray.map((position: Cartesian3): Cartographic => Cartographic.fromCartesian(position));
    const terrainSamples = await sampleDemoTerrain(terrain.provider, rayLocations);
    if (disposed || viewer.isDestroyed() || request !== generation) return;
    const result = assessSightline(rayLocations.map((point: Cartographic): number => point.height), terrainSamples.map((point: Cartographic): number => point.height));
    clear(viewer, entities);
    const split = result.firstBlocked ?? ray.length - 1;
    if (split > 0) entities.push(viewer.entities.add({ polyline: { positions: ray.slice(0, split + 1), width: 5, arcType: ArcType.NONE, material: Color.LIME, depthFailMaterial: Color.LIME.withAlpha(0.45) } }));
    if (result.firstBlocked !== null) entities.push(viewer.entities.add({ polyline: { positions: ray.slice(split), width: 5, arcType: ArcType.NONE, material: Color.ORANGERED, depthFailMaterial: Color.ORANGERED.withAlpha(0.7) } }));
    entities.push(marker(viewer, start, `A · 离地 ${observerHeight} m`, Color.LIME), marker(viewer, end, `B · 离地 ${targetHeight} m`, Color.ORANGE));
    report(`${result.firstBlocked === null ? "采样范围内可通视" : "检测到地形遮挡"} · 最小净空 ${result.minimumClearance.toFixed(0)} m · 129 点、L${TERRAIN_SAMPLE_LEVEL} 合成 DEM。绿线至首个遮挡，红线表示其后视线；仅离散地形通视，可能漏过窄障碍，不含建筑或完整可视域。`);
    viewer.scene.requestRender();
  };
  const refresh = (): void => { if (!disposed && !viewer.isDestroyed()) void recompute().catch((error: unknown): void => { if (!disposed && !viewer.isDestroyed()) report(error instanceof Error ? error.message : "通视采样失败。"); }); };
  try { await recompute(); }
  catch (error: unknown) { terrain.dispose(); throw error; }
  focusTerrain(viewer);
  return { actions: [{ label: "重新分析", run: refresh }, { label: "重置视角", run: (): void => focusTerrain(viewer) }], sliders: [
    { id: "observer-height", label: "观察点离地", min: 50, max: 5000, step: 50, value: observerHeight, unit: "m", onChange: (value: number): void => { observerHeight = value; refresh(); } },
    { id: "target-height", label: "目标点离地", min: 50, max: 5000, step: 50, value: targetHeight, unit: "m", onChange: (value: number): void => { targetHeight = value; refresh(); } },
  ], dispose: (): void => { if (disposed) return; disposed = true; generation += 1; clear(viewer, entities); terrain.dispose(); } };
}

/** 三个入口共享可采样的 TerrainProvider，各自拥有自己的实体与异步计算生命周期。 */
export async function setupTerrainAnalysis(id: string, viewer: Viewer, report: Reporter): Promise<ExampleSession> {
  if (id === "terrain-profile") return setupProfile(viewer, report);
  if (id === "terrain-clamp") return setupClamp(viewer, report);
  return setupSightline(viewer, report);
}
