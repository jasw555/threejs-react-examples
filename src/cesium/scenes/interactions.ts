import {
  ArcType,
  CallbackProperty,
  Cartesian2,
  Cartesian3,
  Cartographic,
  ClippingPlane,
  ClippingPlaneCollection,
  Color,
  ConstantProperty,
  Entity,
  HeadingPitchRange,
  LabelStyle,
  Math as CesiumMath,
  Matrix4,
  PolygonHierarchy,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Transforms,
  VerticalOrigin,
  type Viewer,
} from "cesium";
import { formatArea, formatDistance, measureLocalPolygon, measureSurfaceDistance } from "../measurements";
import type { ExampleSession } from "../types";

type SketchKind = "point" | "line" | "polygon";
type Reporter = (message: string) => void;

interface City {
  name: string;
  longitude: number;
  latitude: number;
  role: string;
}

interface Sketch {
  points: Cartesian3[];
  preview: Cartesian3 | undefined;
  complete: boolean;
  clear: () => void;
  refresh: () => void;
  dispose: () => void;
}

const ACCENT = Color.fromCssColorString("#62e4cb");
const CITIES: City[] = [
  { name: "武汉", longitude: 114.3054, latitude: 30.5931, role: "湖北省省会" },
  { name: "宜昌", longitude: 111.2865, latitude: 30.6919, role: "长江沿岸城市" },
  { name: "襄阳", longitude: 112.1224, latitude: 32.009, role: "汉江沿岸城市" },
  { name: "荆州", longitude: 112.2397, latitude: 30.3352, role: "江汉平原城市" },
  { name: "黄石", longitude: 115.0389, latitude: 30.1997, role: "鄂东沿江城市" },
];

function focus(viewer: Viewer, height = 160_000): void {
  viewer.camera.setView({
    destination: Cartesian3.fromDegrees(114.3, 30.59, height),
    orientation: { heading: 0, pitch: -CesiumMath.PI_OVER_TWO, roll: 0 },
  });
}

function removeEntities(viewer: Viewer, entities: Entity[]): void {
  // 异步初始化返回前，路由切换可能已经销毁 Viewer。
  if (!viewer.isDestroyed()) {
    entities.forEach((entity: Entity): void => { viewer.entities.remove(entity); });
    viewer.scene.requestRender();
  }
  entities.length = 0;
}

function addVertex(viewer: Viewer, position: Cartesian3, text: string): Entity {
  return viewer.entities.add({
    position,
    point: { pixelSize: 10, color: ACCENT, outlineColor: Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
    label: {
      text, font: "13px sans-serif", fillColor: Color.WHITE,
      style: LabelStyle.FILL_AND_OUTLINE, outlineColor: Color.fromCssColorString("#0b1b31"), outlineWidth: 4,
      pixelOffset: new Cartesian2(0, -19), verticalOrigin: VerticalOrigin.BOTTOM,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  });
}

function coordinates(position: Cartesian3): string {
  const value = Cartographic.fromCartesian(position);
  return `${CesiumMath.toDegrees(value.longitude).toFixed(5)}° E，${CesiumMath.toDegrees(value.latitude).toFixed(5)}° N`;
}

/** 统一拾取 WGS84 椭球，确保测量顶点、显示线和算法使用同一表面。 */
function pickSurface(viewer: Viewer, position: Cartesian2): Cartesian3 | undefined {
  return viewer.camera.pickEllipsoid(position, viewer.scene.globe.ellipsoid);
}

function pickedEntity(value: unknown): Entity | undefined {
  if (typeof value !== "object" || value === null || !("id" in value)) return undefined;
  return value.id instanceof Entity ? value.id : undefined;
}

function setupPicking(viewer: Viewer, report: Reporter): ExampleSession {
  focus(viewer, 780_000);
  const entities = CITIES.map((city: City): Entity =>
    addVertex(viewer, Cartesian3.fromDegrees(city.longitude, city.latitude), city.name),
  );
  const handler = new ScreenSpaceEventHandler(viewer.canvas);
  handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent): void => {
    const picked: unknown = viewer.scene.pick(event.position);
    const entity = pickedEntity(picked);
    const index = entity ? entities.indexOf(entity) : -1;
    entities.forEach((item: Entity, itemIndex: number): void => {
      if (item.point) item.point.color = new ConstantProperty(itemIndex === index ? Color.ORANGE : ACCENT);
    });
    if (index >= 0) {
      const city = CITIES[index];
      report(`${city.name} · ${city.role}｜经度 ${city.longitude.toFixed(4)}°，纬度 ${city.latitude.toFixed(4)}°｜本地示例点位`);
    } else {
      const position = pickSurface(viewer, event.position);
      report(position ? `当前位置：${coordinates(position)}；点击城市点查看属性。` : "请点击地球表面或城市点。");
    }
    viewer.scene.requestRender();
  }, ScreenSpaceEventType.LEFT_CLICK);
  report("点击湖北城市点，读取本地属性并高亮；点击地球表面显示经纬度。");
  return {
    actions: [{ label: "定位湖北", run: (): void => focus(viewer, 780_000) }],
    dispose: (): void => {
      if (!handler.isDestroyed()) handler.destroy();
      removeEntities(viewer, entities);
    },
  };
}

/**
 * 草稿分为已确认顶点与鼠标预览点。CallbackProperty 只读取当前状态，
 * 不把预览点写回顶点数组，因此移动鼠标不会改变测量结果或撤销历史。
 */
function createSketch(viewer: Viewer, getKind: () => SketchKind): Sketch {
  const vertices: Entity[] = [];
  let disposed = false;
  const sketch: Sketch = {
    points: [], preview: undefined, complete: false,
    clear: (): void => {
      if (disposed || viewer.isDestroyed()) return;
      sketch.points.length = 0;
      sketch.preview = undefined;
      sketch.complete = false;
      sketch.refresh();
    },
    refresh: (): void => {
      if (disposed || viewer.isDestroyed()) return;
      removeEntities(viewer, vertices);
      sketch.points.forEach((position: Cartesian3, index: number): void => {
        vertices.push(addVertex(viewer, position, `${index + 1}`));
      });
      viewer.scene.requestRender();
    },
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      removeEntities(viewer, [...vertices, line, polygon]);
      vertices.length = 0;
      sketch.points.length = 0;
      sketch.preview = undefined;
    },
  };
  const currentPositions = (): Cartesian3[] =>
    sketch.preview && !sketch.complete ? [...sketch.points, sketch.preview] : [...sketch.points];
  const line = viewer.entities.add({
    polyline: {
      positions: new CallbackProperty((): Cartesian3[] => {
        const points = currentPositions();
        if (getKind() === "polygon" && points.length >= 3) points.push(points[0]);
        return points;
      }, false),
      show: new CallbackProperty((): boolean => getKind() !== "point" && currentPositions().length > 1, false),
      width: 3, material: ACCENT, arcType: ArcType.GEODESIC,
    },
  });
  const polygon = viewer.entities.add({
    polygon: {
      hierarchy: new CallbackProperty((): PolygonHierarchy => new PolygonHierarchy(currentPositions()), false),
      show: new CallbackProperty((): boolean => getKind() === "polygon" && currentPositions().length >= 3, false),
      material: ACCENT.withAlpha(0.24), height: 0,
    },
  });
  return sketch;
}

/** 独立事件处理器不覆盖 Viewer 默认控件；调用方必须在会话退出时 destroy。 */
function attachSketchInput(
  viewer: Viewer,
  sketch: Sketch,
  onClick: (position: Cartesian3) => void,
  onFinish: () => void,
): ScreenSpaceEventHandler {
  const handler = new ScreenSpaceEventHandler(viewer.canvas);
  handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent): void => {
    const position = pickSurface(viewer, event.position);
    if (position) onClick(position);
  }, ScreenSpaceEventType.LEFT_CLICK);
  handler.setInputAction((event: ScreenSpaceEventHandler.MotionEvent): void => {
    sketch.preview = sketch.points.length > 0 && !sketch.complete ? pickSurface(viewer, event.endPosition) : undefined;
    viewer.scene.requestRender();
  }, ScreenSpaceEventType.MOUSE_MOVE);
  handler.setInputAction(onFinish, ScreenSpaceEventType.RIGHT_CLICK);
  return handler;
}

/** 距离在 WGS84 椭球上累计；面积使用局部 ENU 平面近似，界面明确限制适用范围。 */
function setupMeasurement(viewer: Viewer, report: Reporter, isArea: boolean): ExampleSession {
  focus(viewer, 105_000);
  const kind = isArea ? "polygon" : "line";
  const sketch = createSketch(viewer, (): SketchKind => kind);
  const hint = isArea
    ? "左键依次选择至少 3 个顶点，右键完成。面积为局部 ENU 平面投影近似，建议跨度 ≤100 km，边界请勿自交。"
    : "左键添加测量点，右键完成。结果为 WGS84 椭球逐段测地线距离，不含地形起伏。";
  const update = (): void => {
    const count = sketch.points.length;
    if (isArea && count >= 3) {
      const result = measureLocalPolygon(sketch.points);
      const scope = result.span > 100_000 ? "超出建议 100 km 范围，结果仅供演示" : "局部 ENU 投影近似，建议跨度 ≤100 km";
      report(`${sketch.complete ? "测量完成" : "测量中"}｜${count} 个顶点｜面积 ≈ ${formatArea(result.area)}｜${scope}；边界请勿自交。`);
    } else {
      report(`${sketch.complete ? "测量完成" : "测量中"}｜${count} 个点｜${isArea ? "边界长度" : "地表距离"} ${formatDistance(measureSurfaceDistance(sketch.points))}。${isArea ? "至少 3 点形成面。" : ""}右键完成。`);
    }
  };
  const finish = (): void => {
    if (sketch.points.length < (isArea ? 3 : 2)) { report(hint); return; }
    sketch.complete = true;
    sketch.preview = undefined;
    sketch.refresh();
    update();
  };
  const handler = attachSketchInput(viewer, sketch, (position: Cartesian3): void => {
    if (sketch.complete) { report("本轮已完成；点击“新一轮测量”重新开始。"); return; }
    const previous = sketch.points.at(-1);
    if (previous && Cartesian3.distance(previous, position) < 0.1) return;
    sketch.points.push(position);
    sketch.preview = undefined;
    sketch.refresh();
    update();
  }, finish);
  const clear = (): void => { sketch.clear(); report(hint); };
  report(hint);
  return {
    actions: [
      { label: "完成测量", run: finish },
      { label: "撤销上一点", run: (): void => { sketch.points.pop(); sketch.complete = false; sketch.preview = undefined; sketch.refresh(); update(); } },
      { label: "新一轮测量", run: clear },
      { label: "清除", run: clear },
    ],
    dispose: (): void => {
      if (!handler.isDestroyed()) handler.destroy();
      sketch.dispose();
    },
  };
}

function addDrawing(viewer: Viewer, kind: SketchKind, positions: Cartesian3[]): Entity {
  if (kind === "point") return addVertex(viewer, positions[0], "标记点");
  if (kind === "line") return viewer.entities.add({ polyline: { positions, width: 3, material: Color.ORANGE, arcType: ArcType.GEODESIC } });
  return viewer.entities.add({
    polygon: { hierarchy: new PolygonHierarchy(positions), material: Color.ORANGE.withAlpha(0.35), height: 0 },
    polyline: { positions: [...positions, positions[0]], width: 2, material: Color.ORANGE, arcType: ArcType.GEODESIC },
  });
}

function setupDrawing(viewer: Viewer, report: Reporter): ExampleSession {
  focus(viewer, 130_000);
  let mode: SketchKind = "point";
  const completed: Entity[] = [];
  const sketch = createSketch(viewer, (): SketchKind => mode);
  const modeName = (): string => ({ point: "点", line: "线", polygon: "面" })[mode];
  const hint = (): void => report(`当前绘制${modeName()}｜左键添加${mode === "point" ? "标记" : "顶点，右键完成"}；已完成 ${completed.length} 个图形。切换模式会清除未完成的草稿。`);
  const finish = (): void => {
    if (mode === "point") { hint(); return; }
    if (sketch.points.length < (mode === "polygon" ? 3 : 2)) { report(`绘制${modeName()}至少需要 ${mode === "polygon" ? 3 : 2} 个点。`); return; }
    completed.push(addDrawing(viewer, mode, [...sketch.points]));
    sketch.clear();
    hint();
  };
  const handler = attachSketchInput(viewer, sketch, (position: Cartesian3): void => {
    if (mode === "point") {
      completed.push(addDrawing(viewer, mode, [position]));
      report(`已添加标记点：${coordinates(position)}｜共 ${completed.length} 个图形。`);
    } else {
      sketch.points.push(position);
      sketch.preview = undefined;
      sketch.refresh();
      report(`正在绘制${modeName()}：${sketch.points.length} 个顶点；右键或点击“完成图形”。`);
    }
    viewer.scene.requestRender();
  }, finish);
  const setMode = (next: SketchKind): void => { mode = next; sketch.clear(); hint(); };
  hint();
  return {
    actions: [
      { label: "绘制点", run: (): void => setMode("point") },
      { label: "绘制线", run: (): void => setMode("line") },
      { label: "绘制面", run: (): void => setMode("polygon") },
      { label: "完成图形", run: finish },
      { label: "撤销", run: (): void => {
        if (sketch.points.length > 0) { sketch.points.pop(); sketch.preview = undefined; sketch.refresh(); }
        else { const entity = completed.pop(); if (entity) viewer.entities.remove(entity); }
        hint(); viewer.scene.requestRender();
      } },
      { label: "清除全部", run: (): void => { sketch.clear(); removeEntities(viewer, completed); hint(); } },
    ],
    dispose: (): void => {
      if (!handler.isDestroyed()) handler.destroy();
      sketch.dispose();
      removeEntities(viewer, completed);
    },
  };
}

/** 四个裁剪平面在同一个 ENU 坐标架内定义；底面和侧壁只是独立的显示几何。 */
function setupClipping(viewer: Viewer, report: Reporter): ExampleSession {
  const globe = viewer.scene.globe;
  const originalClipping = globe.clippingPlanes;
  const originalBackFaceCulling = globe.backFaceCulling;
  const origin = Cartesian3.fromDegrees(114.3, 30.59);
  const transform = Transforms.eastNorthUpToFixedFrame(origin);
  const helpers: Entity[] = [];
  let halfWidth = 15_000;
  let disposed = false;
  const clipping = new ClippingPlaneCollection({
    modelMatrix: transform,
    planes: [
      new ClippingPlane(new Cartesian3(1, 0, 0), -halfWidth),
      new ClippingPlane(new Cartesian3(-1, 0, 0), -halfWidth),
      new ClippingPlane(new Cartesian3(0, 1, 0), -halfWidth),
      new ClippingPlane(new Cartesian3(0, -1, 0), -halfWidth),
    ],
    unionClippingRegions: false,
    edgeColor: Color.ORANGE,
    edgeWidth: 2,
  });
  globe.clippingPlanes = clipping;
  globe.backFaceCulling = true;
  const status = (): void => report(`地球裁剪${clipping.enabled ? "已开启" : "已关闭"}｜四个真实裁剪平面，范围 ${halfWidth * 2 / 1000} × ${halfWidth * 2 / 1000} km；底部与侧壁为本地示意几何，深度 4 km。`);
  const refresh = (): void => {
    removeEntities(viewer, helpers);
    for (let index = 0; index < clipping.length; index += 1) clipping.get(index).distance = -halfWidth;
    const corners = [
      new Cartesian3(-halfWidth, -halfWidth, 0), new Cartesian3(halfWidth, -halfWidth, 0),
      new Cartesian3(halfWidth, halfWidth, 0), new Cartesian3(-halfWidth, halfWidth, 0),
    ].map((point: Cartesian3): Cartographic => Cartographic.fromCartesian(Matrix4.multiplyByPoint(transform, point, new Cartesian3())));
    const top = corners.map((point: Cartographic): Cartesian3 => Cartesian3.fromRadians(point.longitude, point.latitude));
    const bottom = corners.map((point: Cartographic): Cartesian3 => Cartesian3.fromRadians(point.longitude, point.latitude, -4_000));
    helpers.push(viewer.entities.add({
      polygon: { hierarchy: new PolygonHierarchy(bottom), perPositionHeight: true, material: Color.fromCssColorString("#143c58") },
      show: clipping.enabled,
    }));
    helpers.push(viewer.entities.add({
      wall: {
        positions: [...top, top[0]], minimumHeights: [-4000, -4000, -4000, -4000, -4000], maximumHeights: [0, 0, 0, 0, 0],
        material: Color.fromCssColorString("#dd9858").withAlpha(0.85), outline: true, outlineColor: Color.ORANGE,
      },
      show: clipping.enabled,
    }));
    viewer.scene.requestRender();
    status();
  };
  const resetView = (): void => {
    viewer.camera.lookAt(origin, new HeadingPitchRange(CesiumMath.toRadians(25), CesiumMath.toRadians(-55), 100_000));
    viewer.camera.lookAtTransform(Matrix4.IDENTITY);
  };
  refresh();
  resetView();
  return {
    actions: [
      { label: "开启 / 关闭裁剪", run: (): void => { clipping.enabled = !clipping.enabled; refresh(); } },
      { label: "重置视角", run: resetView },
    ],
    sliders: [{
      id: "clip-width", label: "裁剪范围边长", min: 10, max: 60, step: 2, value: 30, unit: "km",
      onChange: (value: number): void => { halfWidth = value * 500; refresh(); },
    }],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      if (!viewer.isDestroyed() && !globe.isDestroyed()) {
        if (globe.clippingPlanes === clipping) globe.clippingPlanes = originalClipping;
        globe.backFaceCulling = originalBackFaceCulling;
      }
      if (!clipping.isDestroyed()) clipping.destroy();
      removeEntities(viewer, helpers);
    },
  };
}

/** 交互回调与草稿均局限于本次会话；dispose 在正常退出和异步晚到路径都可重复执行。 */
export function setupInteractions(id: string, viewer: Viewer, report: Reporter): ExampleSession {
  switch (id) {
    case "picking": return setupPicking(viewer, report);
    case "distance": return setupMeasurement(viewer, report, false);
    case "area": return setupMeasurement(viewer, report, true);
    case "drawing": return setupDrawing(viewer, report);
    case "clipping": return setupClipping(viewer, report);
    default: throw new Error(`未知的 Cesium 交互示例：${id}`);
  }
}
