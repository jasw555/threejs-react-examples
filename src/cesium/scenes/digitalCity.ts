import {
  BoxOutlineGeometry, Cartesian2, Cartesian3, CircleGeometry,
  Color, ColorGeometryInstanceAttribute, GeometryInstance, HeadingPitchRange,
  LabelCollection, LabelStyle, Material, MaterialAppearance, Matrix4,
  PerInstanceColorAppearance, PointPrimitiveCollection, PolygonGeometry,
  PolygonHierarchy, PolylineCollection, Primitive, ScreenSpaceEventHandler,
  ScreenSpaceEventType, Transforms, Viewer,
  type Entity, type ImageryLayer,
} from "cesium";
import { CITY_BUILDINGS, CITY_CENTER, CITY_LANDMARK, CITY_RIVER_POINTS, CITY_RIVER_WIDTH, CITY_ROADS } from "../digitalCityData";
import type { CityBuilding, CityPoint } from "../digitalCityData";
import type { ExampleSession } from "../types";
import { createBuildingMaterial, createRadarMaterial, createTrafficMaterial, createWaterMaterial } from "./digitalCityMaterials";
import { createCityBuildingGeometry } from "../cityBuildingGeometry";

const CYAN = Color.fromCssColorString("#4ddbea");
const AMBER = Color.fromCssColorString("#ffb969");

function ribbon(points: readonly CityPoint[], width: number): CityPoint[] {
  const side = (direction: number): CityPoint[] => points.map((point: CityPoint, index: number): CityPoint => {
    const before = points[Math.max(0, index - 1)];
    const after = points[Math.min(points.length - 1, index + 1)];
    const length = Math.hypot(after.x - before.x, after.y - before.y);
    return { x: point.x - (after.y - before.y) / length * width / 2 * direction, y: point.y + (after.x - before.x) / length * width / 2 * direction };
  });
  return [...side(1), ...side(-1).reverse()];
}

function buildingDetails(building: CityBuilding): string {
  return `${building.name} · ${building.district}\n高度 ${building.height} m · 入驻率 ${building.occupancy}%\n模拟日用电 ${building.energy.toLocaleString()} kWh${building.alert ? " · 设备告警待巡检" : " · 设备正常"}\n以上属性均为合成演示数据。`;
}

/**
 * 城区几何在 ENU 米制坐标中生成，再统一变换到 ECEF。楼体合批以减少 draw call，
 * 交通/扫描/水面共享累计时间。会话拥有自建几何、材质与监听器，退出时恢复环境状态。
 */
export function setupDigitalCity(viewer: Viewer, report: (message: string) => void): ExampleSession {
  const scene = viewer.scene;
  const canvas = scene.canvas;
  const bloom = scene.postProcessStages.bloom;
  const original = {
    render: scene.requestRenderMode, base: Color.clone(scene.globe.baseColor), background: Color.clone(scene.backgroundColor),
    groundAtmosphere: scene.globe.showGroundAtmosphere, skyAtmosphere: scene.skyAtmosphere?.show,
    skyBox: scene.skyBox?.show, fog: scene.fog.enabled, fxaa: scene.postProcessStages.fxaa.enabled, bloom: bloom.enabled,
  };
  const bloomUniforms = ["contrast", "brightness", "delta", "sigma", "stepSize"].map((name: string): { name: string; value: unknown } => ({ name, value: bloom.uniforms[name] }));
  const imagery: { layer: ImageryLayer; show: boolean }[] = [];
  for (let index = 0; index < viewer.imageryLayers.length; index += 1) {
    const layer = viewer.imageryLayers.get(index);
    imagery.push({ layer, show: layer.show });
    layer.show = false;
  }
  type OwnedPrimitive = Primitive | PolylineCollection | LabelCollection | PointPrimitiveCollection;
  const ownedPrimitives: OwnedPrimitive[] = [];
  const ownedEntities: Entity[] = [];
  const ownPrimitive = <T extends OwnedPrimitive>(primitive: T): T => {
    scene.primitives.add(primitive);
    ownedPrimitives.push(primitive);
    return primitive;
  };
  const ownEntity = (options: Entity.ConstructorOptions): Entity => {
    const entity = viewer.entities.add(options);
    ownedEntities.push(entity);
    return entity;
  };
  const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(CITY_CENTER.longitude, CITY_CENTER.latitude));
  const world = (x: number, y: number, z = 0): Cartesian3 => Matrix4.multiplyByPoint(frame, new Cartesian3(x, y, z), new Cartesian3());
  const material = createBuildingMaterial();
  const water = createWaterMaterial();
  const trafficMaterials: Material[] = [];
  const radar = createRadarMaterial();
  scene.requestRenderMode = false;
  scene.globe.baseColor = Color.fromCssColorString("#020911");
  scene.globe.showGroundAtmosphere = false;
  if (scene.skyAtmosphere) scene.skyAtmosphere.show = false;
  if (scene.skyBox) scene.skyBox.show = false;
  scene.backgroundColor = Color.fromCssColorString("#020711");
  scene.fog.enabled = false;
  scene.postProcessStages.fxaa.enabled = true;
  bloom.enabled = true;
  bloom.uniforms.contrast = 45;
  bloom.uniforms.brightness = -0.25;
  bloom.uniforms.delta = 0.7;
  bloom.uniforms.sigma = 2;
  bloom.uniforms.stepSize = 1;

  // 用一个实体矩形作为街区地基，所有楼体在两个 Primitive 中批量绘制。
  ownEntity({ position: world(0, 0, -2), box: { dimensions: new Cartesian3(2800, 2500, 6), material: Color.fromCssColorString("#061421") } });
  const instances: GeometryInstance[] = [];
  const outlines: GeometryInstance[] = [];
  for (const building of CITY_BUILDINGS) {
    const dimensions = new Cartesian3(building.width, building.depth, building.height);
    const geometry = createCityBuildingGeometry(building.width, building.depth, building.height);
    const modelMatrix = Matrix4.multiplyByTranslation(frame, new Cartesian3(building.x, building.y, building.height / 2 + 4), new Matrix4());
    instances.push(new GeometryInstance({ id: building.id, geometry, modelMatrix }));
    outlines.push(new GeometryInstance({ geometry: BoxOutlineGeometry.fromDimensions({ dimensions }), modelMatrix, attributes: { color: ColorGeometryInstanceAttribute.fromColor((building.alert ? AMBER : CYAN).withAlpha(0.32)) } }));
  }
  ownPrimitive(new Primitive({ geometryInstances: instances, appearance: new MaterialAppearance({ material, flat: true, closed: true, translucent: false }), asynchronous: false, compressVertices: false }));
  ownPrimitive(new Primitive({ geometryInstances: outlines, appearance: new PerInstanceColorAppearance({ flat: true, translucent: true }), asynchronous: false, allowPicking: false }));

  const waterPoints = ribbon(CITY_RIVER_POINTS, CITY_RIVER_WIDTH);
  ownPrimitive(new Primitive({ geometryInstances: new GeometryInstance({ geometry: new PolygonGeometry({ polygonHierarchy: new PolygonHierarchy(waterPoints.map((point: CityPoint): Cartesian3 => world(point.x, point.y, 5))), perPositionHeight: true, vertexFormat: MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat }) }), appearance: new MaterialAppearance({ material: water, flat: true, translucent: false }), asynchronous: false, allowPicking: false }));
  const roads = ownPrimitive(new PolylineCollection());
  for (const road of CITY_ROADS) {
    const traffic = createTrafficMaterial();
    trafficMaterials.push(traffic);
    const positions = road.points.map((point: CityPoint): Cartesian3 => world(point.x, point.y, road.kind === "bridge" ? 11 : 7));
    roads.add({ positions, width: road.kind === "street" ? 1.5 : 3, material: traffic });
  }
  // 岸线保持克制的青色细光，与橙色交通路网区分。
  for (const bank of [waterPoints.slice(0, CITY_RIVER_POINTS.length), waterPoints.slice(CITY_RIVER_POINTS.length)]) {
    roads.add({ positions: bank.map((point: CityPoint): Cartesian3 => world(point.x, point.y, 7)), width: 2, material: Material.fromType("Color", { color: CYAN.withAlpha(0.55) }) });
  }

  const landmark = world(CITY_LANDMARK.x, CITY_LANDMARK.y);
  ownEntity({ name: "星港之塔 · 合成地标", position: world(CITY_LANDMARK.x, CITY_LANDMARK.y, 196), cylinder: { length: 380, topRadius: 3, bottomRadius: 18, material: CYAN.withAlpha(0.85) } });
  for (const [height, radius] of [[108, 38], [256, 26], [340, 10]]) {
    ownEntity({ position: world(CITY_LANDMARK.x, CITY_LANDMARK.y, height), ellipsoid: { radii: new Cartesian3(radius, radius, radius * 0.85), material: Color.fromCssColorString("#093a58"), outline: true, outlineColor: CYAN, subdivisions: 48, stackPartitions: 10, slicePartitions: 20 } });
    const ring = Array.from({ length: 97 }, (_, index: number): Cartesian3 => world(CITY_LANDMARK.x + Math.cos(index / 96 * Math.PI * 2) * radius * 1.04, CITY_LANDMARK.y + Math.sin(index / 96 * Math.PI * 2) * radius * 1.04, height));
    roads.add({ positions: ring, width: 2.5, material: Material.fromType("Color", { color: CYAN }) });
  }
  const radarPrimitive = ownPrimitive(new Primitive({ geometryInstances: new GeometryInstance({ geometry: new CircleGeometry({ center: landmark, radius: 820, height: 8, vertexFormat: MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat }) }), appearance: new MaterialAppearance({ material: radar, flat: true }), asynchronous: false, allowPicking: false }));
  const labels = ownPrimitive(new LabelCollection());
  labels.add({ position: world(CITY_LANDMARK.x, CITY_LANDMARK.y, 407), text: "星港之塔", font: '13px "Microsoft YaHei"', fillColor: CYAN, style: LabelStyle.FILL_AND_OUTLINE, outlineColor: Color.BLACK, outlineWidth: 3, showBackground: true, backgroundColor: Color.fromCssColorString("#061522cc"), pixelOffset: new Cartesian2(0, -12) });
  const alerts = CITY_BUILDINGS.filter((building: CityBuilding): boolean => building.alert);
  for (const building of alerts) {
    labels.add({ id: building.id, position: world(building.x, building.y, building.height + 37), text: "! 设备告警", font: '11px "Microsoft YaHei"', fillColor: AMBER, showBackground: true, backgroundColor: Color.fromCssColorString("#302115dd"), pixelOffset: new Cartesian2(0, -10) });
    ownEntity({ position: world(building.x, building.y, building.height + 13), cylinder: { length: 20, topRadius: 2, bottomRadius: 7, material: AMBER.withAlpha(0.7) } });
  }

  const points = ownPrimitive(new PointPrimitiveCollection());
  const vehicles = CITY_ROADS.filter((road): boolean => road.kind !== "street").slice(0, 28).map((road, index: number) => {
    const positions = road.points.map((point: CityPoint): Cartesian3 => world(point.x, point.y, road.kind === "bridge" ? 14 : 10));
    const lengths = positions.slice(1).map((point: Cartesian3, segment: number): number => Cartesian3.distance(point, positions[segment]));
    return { point: points.add({ position: positions[0], pixelSize: 4, color: index % 4 === 0 ? Color.WHITE : AMBER, outlineColor: AMBER.withAlpha(0.2), outlineWidth: 3 }), positions, lengths, total: lengths.reduce((a: number, b: number): number => a + b, 0), offset: index * 73 };
  });
  const boat = points.add({ position: world(CITY_RIVER_POINTS[0].x, CITY_RIVER_POINTS[0].y, 9), pixelSize: 8, color: CYAN, outlineColor: CYAN.withAlpha(0.2), outlineWidth: 4 });
  let elapsed = 0;
  let previous = performance.now();
  let speed = 1;
  let running = true;
  let orbiting = false;
  let heading = -0.5;
  let alertIndex = 0;
  let disposed = false;
  let selection: Entity | undefined;
  const selectBuilding = (building: CityBuilding): void => {
    if (selection) viewer.entities.remove(selection);
    selection = viewer.entities.add({ position: world(building.x, building.y, building.height / 2 + 4), box: { dimensions: new Cartesian3(building.width + 1, building.depth + 1, building.height + 1), fill: false, outline: true, outlineColor: Color.WHITE } });
    report(buildingDetails(building));
  };
  const focus = (): void => {
    orbiting = false;
    viewer.camera.lookAt(world(30, 20, 20), new HeadingPitchRange(-0.5, -0.60, 3300));
    viewer.camera.lookAtTransform(Matrix4.IDENTITY);
  };
  focus();
  const removeFrame = scene.preUpdate.addEventListener((): void => {
    if (disposed || viewer.isDestroyed()) return;
    const now = performance.now();
    const delta = Math.min((now - previous) / 1000, 0.1);
    previous = now;
    if (!running) return;
    elapsed += delta * speed;
    material.uniforms.time = elapsed;
    water.uniforms.time = elapsed;
    for (const traffic of trafficMaterials) traffic.uniforms.time = elapsed;
    radar.uniforms.time = elapsed;
    for (const vehicle of vehicles) {
      let distance = (elapsed * 32 + vehicle.offset) % vehicle.total;
      let segment = 0;
      while (segment < vehicle.lengths.length - 1 && distance > vehicle.lengths[segment]) distance -= vehicle.lengths[segment++];
      vehicle.point.position = Cartesian3.lerp(vehicle.positions[segment], vehicle.positions[segment + 1], distance / vehicle.lengths[segment], new Cartesian3());
    }
    const progress = (elapsed * 0.024) % (CITY_RIVER_POINTS.length - 1);
    const riverStart = CITY_RIVER_POINTS[Math.floor(progress)];
    const riverEnd = CITY_RIVER_POINTS[Math.floor(progress) + 1];
    const fraction = progress % 1;
    boat.position = world(riverStart.x + (riverEnd.x - riverStart.x) * fraction, riverStart.y + (riverEnd.y - riverStart.y) * fraction, 9);
    if (orbiting && running) {
      heading += delta * 0.06;
      viewer.camera.lookAt(world(30, 20, 20), new HeadingPitchRange(heading, -0.60, 3300));
      viewer.camera.lookAtTransform(Matrix4.IDENTITY);
    }
  });
  const handler = new ScreenSpaceEventHandler(canvas);
  handler.setInputAction((event: { position: Cartesian2 }): void => {
    const picked: unknown = scene.pick(event.position);
    if (typeof picked !== "object" || picked === null || !("id" in picked) || typeof picked.id !== "string") return;
    const building = CITY_BUILDINGS.find((item: CityBuilding): boolean => item.id === picked.id);
    if (building) selectBuilding(building);
  }, ScreenSpaceEventType.LEFT_CLICK);
  const stopOrbit = (): void => { if (orbiting) { orbiting = false; report("镜头环绕已停止，可自由查看城区。点击建筑查看模拟属性。"); } };
  canvas.addEventListener("pointerdown", stopOrbit);
  canvas.addEventListener("wheel", stopOrbit, { passive: true });
  report(`${CITY_BUILDINGS.length} 栋合成建筑 · ${vehicles.length} 辆模拟车辆 · ${alerts.length} 处演示告警\n点击建筑查看属性；支持暂停动画与镜头环绕。`);
  return { actions: [
    { label: "暂停 / 继续", run: (): void => { if (disposed || viewer.isDestroyed()) return; running = !running; scene.requestRenderMode = running ? false : original.render; scene.requestRender(); report(running ? "城区动态效果已继续。" : "交通、水面、扫描与镜头动画已暂停。"); } },
    { label: "镜头环绕", run: (): void => { orbiting = !orbiting; heading = viewer.camera.heading; report(orbiting ? "正在环绕城区；拖动或缩放会停止环绕。" : "镜头环绕已停止。"); } },
    { label: "雷达开关", run: (): void => { radarPrimitive.show = !radarPrimitive.show; material.uniforms.scan = radarPrimitive.show ? 1 : 0; report(radarPrimitive.show ? "雷达扩散与建筑扫描已开启。" : "雷达扩散与建筑扫描已关闭。"); } },
    { label: "辉光开关", run: (): void => { bloom.enabled = !bloom.enabled; report(bloom.enabled ? "夜景辉光已开启。" : "夜景辉光已关闭。"); } },
    { label: "定位告警", run: (): void => {
      const building = alerts[alertIndex++ % alerts.length];
      orbiting = false;
      viewer.camera.lookAt(world(building.x, building.y, building.height / 2), new HeadingPitchRange(-0.55, -0.4, 600));
      viewer.camera.lookAtTransform(Matrix4.IDENTITY);
      selectBuilding(building);
    } },
    { label: "城区总览", run: (): void => { focus(); report("已返回城区总览，镜头环绕已停止。点击建筑可查看模拟属性。"); } },
  ], sliders: [
    { id: "citySpeed", label: "动画速度", min: 0.2, max: 3, step: 0.1, value: 1, unit: "×", onChange: (value: number): void => { speed = value; } },
    { id: "cityGlow", label: "建筑亮度", min: 0.3, max: 2, step: 0.1, value: 1, unit: "×", onChange: (value: number): void => { material.uniforms.intensity = value; } },
  ], dispose: (): void => {
    if (disposed) return;
    disposed = true;
    removeFrame();
    canvas.removeEventListener("pointerdown", stopOrbit);
    canvas.removeEventListener("wheel", stopOrbit);
    if (!handler.isDestroyed()) handler.destroy();
    if (!viewer.isDestroyed()) {
      if (selection) viewer.entities.remove(selection);
      ownedEntities.forEach((entity: Entity): void => { viewer.entities.remove(entity); });
      ownedPrimitives.forEach((primitive: OwnedPrimitive): void => { scene.primitives.remove(primitive); });
      imagery.forEach(({ layer, show }): void => { if (!layer.isDestroyed()) layer.show = show; });
      scene.requestRenderMode = original.render;
      scene.globe.baseColor = original.base; scene.backgroundColor = original.background;
      scene.globe.showGroundAtmosphere = original.groundAtmosphere;
      if (scene.skyAtmosphere && original.skyAtmosphere !== undefined) scene.skyAtmosphere.show = original.skyAtmosphere;
      if (scene.skyBox && original.skyBox !== undefined) scene.skyBox.show = original.skyBox;
      scene.fog.enabled = original.fog; scene.postProcessStages.fxaa.enabled = original.fxaa; bloom.enabled = original.bloom;
      bloomUniforms.forEach(({ name, value }): void => { bloom.uniforms[name] = value; });
      scene.requestRender();
    }
    // late-result 清理时 Viewer 可能先销毁；集合销毁和手动销毁通过 isDestroyed 去重。
    ownedPrimitives.forEach((primitive: OwnedPrimitive): void => { if (!primitive.isDestroyed()) primitive.destroy(); });
    // Primitive 不拥有 Appearance 材质；道路材质则由 PolylineCollection 销毁。
    for (const ownedMaterial of [material, water, radar]) if (!ownedMaterial.isDestroyed()) ownedMaterial.destroy();
    ownedPrimitives.length = 0; ownedEntities.length = 0;
  } };
}
