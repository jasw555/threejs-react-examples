import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  ClampToEdgeWrapping,
  DoubleSide,
  ExtrudeGeometry,
  MOUSE,
  MathUtils,
  MeshStandardMaterial,
  Path,
  Shape,
  TOUCH,
  TextureLoader,
  Vector2,
  type Group,
  type OrthographicCamera,
  type PerspectiveCamera,
  type Texture,
  type Vector3,
  type WebGLRenderer,
} from "three";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";
import {
  configureTextureSampling,
  disposeTexture,
  getClampedAnisotropy,
} from "@/three/texture";
import styles from "./index.module.scss";
import { MAP_POINTS, type MapPoint } from "./mapPoints";
import { MapPointMarker } from "./MapPointMarker";
import { parseGeoJson, type IGeoFeature, type IGeoFeatureCollection, type TCoordinate, type TGeoGeometry, type TLinearRing, type TPolygonCoordinates } from "./mapGeoJson";

/**
 * 中国三维地图示例。
 *
 * 页面流程是“加载并校验 GeoJSON → 投影坐标 → 创建挤出几何 → 绑定共享材质和交互”。
 * 地图省份保持在同一个文件中直接渲染，省份升降通过 requestAnimationFrame 修改 group
 * 的高度；点位组件挂在省份 Group 下，保持标记与省份动画同步。
 */
/**
 * GeoJSON 文件的浏览器请求地址。
 * public 目录不会出现在最终 URL 中；BASE_URL 会根据 Vite 的部署配置自动补上根路径或子路径。
 */
const GEO_JSON_URL = `${import.meta.env.BASE_URL}china.json`;

/**
 * 中国地图顶部和侧面的颜色贴图地址。
 * 该贴图通过 ExtrudeGeometry 的默认 UV 映射到每个省份的顶面，加载失败时使用纯色材质兜底。
 */
const MAP_TEXTURE_URL = `${import.meta.env.BASE_URL}images/china-map-bg.png`;

/**
 * 地图下方科技感圆环背景的贴图地址。
 * 它只用于视觉装饰，不参与省份点击、升降或地图边界计算。
 */
const CIRCLE_TEXTURE_URL = `${import.meta.env.BASE_URL}images/circle.png`;

/**
 * 地图贴图的原始宽高比：3840 是图片宽度，3744 是图片高度。
 * 这个比例用于保持投影后的地图和背景贴图不变形；如果替换贴图，必须同步更新这两个数值。
 */
const MAP_TEXTURE_ASPECT = 3840 / 3744;

/**
 * 地图投影到 Three.js 世界坐标后的横向总宽度，单位是世界单位。
 * 所有经度会被归一化到 [-MAP_WORLD_WIDTH / 2, MAP_WORLD_WIDTH / 2]。
 */
const MAP_WORLD_WIDTH = 14;

/**
 * 地图投影后的纵向总高度，单位是世界单位。
 * 按贴图宽高比反推，确保地图和 china-map-bg.png 使用相同的纵横比例。
 */
const MAP_WORLD_HEIGHT = MAP_WORLD_WIDTH / MAP_TEXTURE_ASPECT;

/**
 * 普通省份的挤出厚度，单位是世界单位。
 * ExtrudeGeometry 旋转到 XZ 平面后，depth 会表现为地图沿 Y 轴的立体厚度。
 */
const MAP_THICKNESS = 0.38;

/**
 * 离岛和南海诸岛的挤出厚度，单位是世界单位。
 * 小岛面积很小，使用薄几何可以避免透视视角下出现不自然的长柱，同时仍保持三维层次。
 */
const ISLAND_THICKNESS = 0.008;

/**
 * 被点击省份的最大升起高度，单位是世界单位。
 * 动画会让 group.position.y 从 0 平滑移动到这个值，再次点击时回到 0。
 */
const PROVINCE_LIFT_HEIGHT = 0.82;

/**
 * 圆环背景平面的宽度和高度，单位是世界单位。
 * 数值略大于地图尺寸，保证用户拖拽或缩放时圆环不会露出明显边界。
 */
const CIRCLE_SIZE = 18.5;

/**
 * OrbitControls 允许的最小相机距离，单位是世界单位。
 * 数值越小镜头越靠近地图；设置下限可以避免相机穿过地图或贴图细节失真。
 */
const MIN_CAMERA_DISTANCE = 8.5;

/**
 * OrbitControls 允许的最大相机距离，单位是世界单位。
 * 设置上限可以避免地图缩得过小，拖拽边界也会随缩放进度保持在可控范围内。
 */
const MAX_CAMERA_DISTANCE = 29;

/**
 * 初始相机位置，数组顺序是 [x, y, z]，单位是世界单位。
 * y=12.5 提供俯视高度，z=14.5 提供和地图之间的初始观察距离。
 */
const INITIAL_CAMERA_POSITION: [number, number, number] = [0, 12.5, 14.5];

/**
 * 初始相机目标点，数组顺序是 [x, y, z]。
 * 目标点位于地图中心，OrbitControls 会围绕它进行平移和缩放。
 */
const INITIAL_CAMERA_TARGET: [number, number, number] = [0, 0, 0];

interface IMapBounds {
  /** 所有要素中的最小经度。 */
  minLongitude: number;
  /** 所有要素中的最大经度。 */
  maxLongitude: number;
  /** 所有要素中的最小纬度。 */
  minLatitude: number;
  /** 所有要素中的最大纬度。 */
  maxLatitude: number;
}

interface IProvinceMesh {
  id: string;
  name: string;
  /**
   * 一个省份可能由多个挤出几何组成，例如海南省的主岛和大量离岛。
   * 它们仍然放在同一个省份 Group 中，因此点击和升起状态仍保持一致。
   */
  geometries: ExtrudeGeometry[];
  points: { point: MapPoint; position: [number, number, number] }[];
}

interface IMapModel {
  /** 经过坐标投影和挤出处理后，可以直接渲染的省份列表。 */
  provinces: IProvinceMesh[];
}

interface IMapMaterials {
  /** 未选中省份的顶面材质。 */
  top: MeshStandardMaterial;
  /** 已升起省份的顶面材质，包含额外发光效果。 */
  topActive: MeshStandardMaterial;
  /** 未选中省份的侧面材质。 */
  side: MeshStandardMaterial;
  /** 已升起省份的侧面材质，颜色和发光更突出。 */
  sideActive: MeshStandardMaterial;
}

interface IMapControlsApi {
  /** 是否启用阻尼；重置相机时会临时关闭并在结束后恢复。 */
  enableDamping: boolean;
  /** 保存当前位置和目标点，供控制器后续恢复。 */
  saveState: () => void;
  /** 将 target、相机位置和阻尼状态同步到 Three.js 相机。 */
  update: () => void;
  /** 控制器围绕旋转/缩放/平移的目标点。 */
  target: Vector3;
  /** 当前受控制器驱动的透视或正交相机。 */
  object: PerspectiveCamera | OrthographicCamera;
}

/** 地图资源加载状态：loading 加载中，ready 全部成功，partial 部分成功，error 全部失败。 */
type TAssetState = "loading" | "ready" | "partial" | "error";

/**
 * 把 Polygon 和 MultiPolygon 统一成可遍历的 Polygon 数组。
 * @param geometry 已校验的 GeoJSON 几何对象。
 * @returns 单 Polygon 被包成单元素数组，MultiPolygon 原样展开。
 */
function getPolygons(geometry: TGeoGeometry): TPolygonCoordinates[] {
  return geometry.type === "Polygon"
    ? [geometry.coordinates]
    : geometry.coordinates;
}

/**
 * 遍历一个要素的所有坐标，用于计算投影范围。
 * @param feature 需要遍历的省份要素。
 * @param visitor 每遇到一个 [经度, 纬度] 就会被调用一次的访问函数。
 */
function forEachCoordinate(
  feature: IGeoFeature,
  visitor: (coordinate: TCoordinate) => void,
): void {
  getPolygons(feature.geometry).forEach((polygon) => {
    polygon.forEach((ring) => ring.forEach(visitor));
  });
}

/**
 * 计算所有省份的经纬度包围盒，保证地图整体以世界原点为中心。
 * @param features 已校验的省份要素列表。
 * @returns 覆盖全部有效坐标的包围盒；没有有效坐标时返回 null。
 */
function calculateBounds(
  features: readonly IGeoFeature[],
): IMapBounds | null {
  const bounds: IMapBounds = {
    minLongitude: Infinity,
    maxLongitude: -Infinity,
    minLatitude: Infinity,
    maxLatitude: -Infinity,
  };

  features.forEach((feature) => {
    forEachCoordinate(feature, ([longitude, latitude]) => {
      bounds.minLongitude = Math.min(bounds.minLongitude, longitude);
      bounds.maxLongitude = Math.max(bounds.maxLongitude, longitude);
      bounds.minLatitude = Math.min(bounds.minLatitude, latitude);
      bounds.maxLatitude = Math.max(bounds.maxLatitude, latitude);
    });
  });

  return Number.isFinite(bounds.minLongitude) &&
    Number.isFinite(bounds.minLatitude)
    ? bounds
    : null;
}

/**
 * Web Mercator 的纵向投影，和常见的中国地图贴图制作方式保持一致。
 * @param latitude 纬度，单位是度；内部会限制到 Web Mercator 可计算的范围。
 * @returns 投影后的无量纲纵坐标。
 */
function projectLatitude(latitude: number): number {
  // Web Mercator 在两极附近趋于无穷；中国数据范围安全，但仍做保护以避免异常数据破坏几何。
  const safeLatitude = clamp(latitude, -85.05112878, 85.05112878);
  const radians = (safeLatitude * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + radians / 2));
}

/**
 * 将经纬度映射到 Web Mercator 平面上的 XY 坐标，之后几何体整体旋转到 XZ 平面。
 * @param coordinate [经度, 纬度]，单位是度。
 * @param bounds 所有省份共享的经纬度包围盒，用于归一化到地图世界尺寸。
 * @returns 投影后的二维世界坐标，单位是世界单位。
 */
function projectCoordinate(
  [longitude, latitude]: TCoordinate,
  bounds: IMapBounds,
): Vector2 {
  const longitudeRange = Math.max(
    Number.EPSILON,
    bounds.maxLongitude - bounds.minLongitude,
  );
  const x =
    ((longitude - bounds.minLongitude) / longitudeRange - 0.5) *
    MAP_WORLD_WIDTH;
  const minProjectedLatitude = projectLatitude(bounds.minLatitude);
  const maxProjectedLatitude = projectLatitude(bounds.maxLatitude);
  const projectedLatitudeRange = Math.max(
    Number.EPSILON,
    maxProjectedLatitude - minProjectedLatitude,
  );

  const safeLatitude = clamp(latitude, bounds.minLatitude, bounds.maxLatitude);
  const projectedLatitude = projectLatitude(safeLatitude);
  const y =
    ((projectedLatitude - minProjectedLatitude) / projectedLatitudeRange -
      0.5) * MAP_WORLD_HEIGHT;

  return new Vector2(x, y);
}

/**
 * 将一组二维点追加到 Shape 或 Path，供挤出几何使用。
 * @param path Three.js 的 Shape/Path，接收 moveTo 与 lineTo 指令。
 * @param ring GeoJSON 线性环，点顺序决定轮廓边界。
 * @param bounds 用于把经纬度转换成世界坐标的包围盒。
 */
function appendRingToPath(
  path: Path,
  ring: TLinearRing,
  bounds: IMapBounds,
): void {
  const points = ring.map((coordinate) =>
    projectCoordinate(coordinate, bounds),
  );
  const first = points[0];

  path.moveTo(first.x, first.y);
  points.slice(1).forEach((point) => path.lineTo(point.x, point.y));
}

/**
 * 计算线性环的面积。
 *
 * 这里使用鞋带公式只比较各个 Polygon 的相对大小，不把结果当作真实地理面积。
 * 对海南省而言，主岛面积远大于离岛，因此可以稳定地识别出需要正常厚度的主岛。
 * @param ring 要计算的经纬度线性环。
 * @returns 用于相对比较的平面面积值，不代表真实地理面积。
 */
function calculateRingArea(ring: TLinearRing): number {
  if (ring.length < 3) return 0;

  const area = ring.reduce((sum, [longitude, latitude], index) => {
    const next = ring[(index + 1) % ring.length];
    return sum + longitude * next[1] - next[0] * latitude;
  }, 0);

  return Math.abs(area) / 2;
}

/**
 * 返回一个 Polygon 外轮廓的面积，孔洞不参与主岛判定。
 * @param polygon 一个 Polygon 的环集合。
 * @returns 外轮廓面积；没有外轮廓时返回 0。
 */
function calculatePolygonArea(polygon: TPolygonCoordinates): number {
  return polygon[0] ? calculateRingArea(polygon[0]) : 0;
}

/**
 * 根据一个省份的所有外轮廓和孔洞创建有厚度的 ExtrudeGeometry。
 *
 * 海南省需要拆成两组几何：主岛使用正常厚度，离岛使用薄厚度。这样既不会让
 * 南海小岛在透视视角下变成长刺，也不会把海南主岛错误地挤成一张平面。
 * @param feature 当前省份的 GeoJSON 要素。
 * @param bounds 所有省份共享的投影包围盒。
 * @returns 按厚度分组创建的 ExtrudeGeometry 列表。
 */
function createProvinceGeometries(
  feature: IGeoFeature,
  bounds: IMapBounds,
): ExtrudeGeometry[] {
  const polygons = getPolygons(feature.geometry);
  const featureId = String(feature.properties.adcode);
  const isHainan = featureId === "460000";
  const isSouthChinaSea = featureId === "100000_JD";

  // 海南要素包含主岛和许多离岛，取面积最大的 Polygon 作为主岛。
  const mainIslandIndex = isHainan
    ? polygons.reduce(
        (largestIndex, polygon, index) =>
          calculatePolygonArea(polygon) >
          calculatePolygonArea(polygons[largestIndex])
            ? index
            : largestIndex,
        0,
      )
    : -1;

  /** 按挤出厚度分组，避免每一个小岛都单独创建一个几何体。 */
  const shapeGroups = new Map<number, Shape[]>();

  polygons.forEach((polygon, index) => {
    const [outerRing, ...holeRings] = polygon;
    if (!outerRing) return;

    const shape = new Shape();
    appendRingToPath(shape, outerRing, bounds);
    holeRings.forEach((holeRing) => {
      const hole = new Path();
      appendRingToPath(hole, holeRing, bounds);
      shape.holes.push(hole);
    });

    // 南海诸岛全部使用薄厚度；海南只有面积最大的主岛使用正常厚度。
    const depth =
      isSouthChinaSea || (isHainan && index !== mainIslandIndex)
        ? ISLAND_THICKNESS
        : MAP_THICKNESS;
    const shapes = shapeGroups.get(depth) ?? [];
    shapes.push(shape);
    shapeGroups.set(depth, shapes);
  });

  return Array.from(shapeGroups.entries()).map(([depth, shapes]) => {
    /**
     * ExtrudeGeometry 默认沿局部 Z 轴挤出。
     * 旋转 -90 度后，局部 Z 轴变成世界 Y 轴，省份就能沿“竖直方向”升起。
     */
    const geometry = new ExtrudeGeometry(shapes, {
      bevelEnabled: false,
      curveSegments: 1,
      depth,
    });
    geometry.rotateX(-Math.PI / 2);
    geometry.computeVertexNormals();
    return geometry;
  });
}

/**
 * 将 GeoJSON 组织成可渲染的省份几何模型。
 * @param collection 通过结构校验的 GeoJSON FeatureCollection。
 * @returns 包含所有有效省份几何的模型；数据为空或没有有效范围时返回 null。
 */
function buildMapModel(collection: IGeoFeatureCollection): IMapModel | null {
  const bounds = calculateBounds(collection.features);
  if (!bounds) return null;

  const provinces: IProvinceMesh[] = [];
  collection.features.forEach((feature, index) => {
    const geometries = createProvinceGeometries(feature, bounds);
    if (geometries.length === 0) return;

    const rawId = feature.properties.adcode ?? `province-${index}`;
    // 数据中的空 name 要素对应南海诸岛；没有名称时仍保留可点击的可读标签。
    const name = feature.properties.name?.trim() || "南海诸岛";
    provinces.push({
      id: String(rawId),
      name,
      geometries,
      points: MAP_POINTS.filter((point: MapPoint): boolean => point.provinceCode === String(rawId)).map((point: MapPoint) => {
        const projected = projectCoordinate([point.longitude, point.latitude], bounds);
        // 地图几何绕 X 轴旋转 -90° 后，原投影 Y 对应世界 -Z。
        return { point, position: [projected.x, MAP_THICKNESS + 0.035, -projected.y] };
      }),
    });
  });

  return provinces.length > 0 ? { provinces } : null;
}

/**
 * 为地图贴图设置颜色空间和全局 UV 变换。
 * @param texture TextureLoader 返回的地图纹理。
 * @returns 配置完成后的同一个纹理对象。
 */
function configureMapTexture(texture: Texture): Texture {
  // 颜色空间、线性过滤和基础各向异性由公共纹理工具统一处理。
  configureTextureSampling(texture, null, { maxAnisotropy: 4 });
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;

  // ExtrudeGeometry 的默认 UV 直接使用形状的 XY 坐标，这里把世界坐标映射到 0～1。
  texture.repeat.set(1 / MAP_WORLD_WIDTH, 1 / MAP_WORLD_HEIGHT);
  texture.offset.set(0.5, 0.5);
  // repeat/offset 修改后再次标记更新，确保 GPU 侧使用新的 UV 变换。
  texture.needsUpdate = true;
  return texture;
}

/**
 * 为透明圆环贴图设置颜色空间和采样方式。
 * @param texture TextureLoader 返回的圆环纹理。
 * @returns 配置完成后的同一个纹理对象。
 */
function configureCircleTexture(texture: Texture): Texture {
  // 圆环和地图贴图共享照片类纹理的颜色空间与线性采样策略。
  configureTextureSampling(texture, null, { maxAnisotropy: 4 });
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * 将数值限制在指定范围内，供拖拽边界计算使用。
 * @param value 待限制的数值。
 * @param min 允许的最小值。
 * @param max 允许的最大值。
 * @returns 不小于 min 且不大于 max 的数值。
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 按当前相机距离估算地图可平移范围。
 * 镜头越近，可看到的地图范围越小，因此允许目标点移动得更远；拉远到全图时只保留很小的边缘活动区。
 * @param camera 当前 OrbitControls 使用的透视或正交相机。
 * @param target 当前控制器目标点，用于计算相机到地图中心的距离。
 * @returns x/z 两个方向的最大平移范围，单位是世界单位。
 */
function getPanLimits(
  camera: PerspectiveCamera | OrthographicCamera,
  target: Vector3,
): { x: number; z: number } {
  const distance = camera.position.distanceTo(target);
  const zoomProgress = clamp(
    (MAX_CAMERA_DISTANCE - distance) /
      (MAX_CAMERA_DISTANCE - MIN_CAMERA_DISTANCE),
    0,
    1,
  );
  // 取地图尺寸的比例而不是固定像素，窗口大小和设备分辨率变化时边界仍然稳定。
  const panRatio = 0.06 + zoomProgress * 0.34;

  return {
    x: MAP_WORLD_WIDTH * panRatio,
    z: MAP_WORLD_HEIGHT * panRatio,
  };
}

/**
 * 中国三维地图页面。
 * 所有数据解析、几何创建、动画、控制器和界面说明都保留在这个文件中，方便逐段学习。
 */
function ChinaMap(): React.JSX.Element {
  const [selectedPoint, setSelectedPoint] = useState<MapPoint | null>(null);
  // GeoJSON 和两张贴图都在页面首次进入时按需加载，避免影响其他路由的首屏体积。
  const [geoJson, setGeoJson] = useState<IGeoFeatureCollection | null>(null);

  // GeoJSON 请求或结构校验失败时为 true，用于状态提示和错误样式。
  const [geoJsonError, setGeoJsonError] = useState(false);

  // 省份顶面使用的地图贴图；为空时材质回退到蓝色纯色。
  const [mapTexture, setMapTexture] = useState<Texture | null>(null);

  // 地图下方圆环装饰贴图；失败时地图主体仍然可以单独显示。
  const [circleTexture, setCircleTexture] = useState<Texture | null>(null);

  // 两张贴图的聚合加载结果，驱动右上角资源状态文案。
  const [assetState, setAssetState] = useState<TAssetState>("loading");

  // Set 允许多个省份同时升起；点击同一个 id 时复制 Set 并切换其状态。
  const [raisedProvinceIds, setRaisedProvinceIds] = useState<Set<string>>(
    () => new Set<string>(),
  );

  // 最近一次点击的省份 ID，用于左下信息面板显示名称和当前升降状态。
  const [lastSelectedProvinceId, setLastSelectedProvinceId] = useState<
    string | null
  >(null);

  // 控制器 ref 用于重置视角和在每次 change 时限制平移范围。
  const controlsRef = useRef<IMapControlsApi | null>(null);

  // 防止在限制平移时调用 controls.update() 递归触发自身的 change 回调。
  const isClampingRef = useRef(false);

  // Canvas 创建后的 renderer，贴图加载完成后用它读取各向异性过滤上限。
  const rendererRef = useRef<WebGLRenderer | null>(null);

  // 省份 group 的 ref 和当前升起高度由动画循环直接更新，避免为每个省份拆分 React 子组件。
  const provinceGroupRefs = useRef<Map<string, Group>>(new Map());

  // 每个省份当前的 Y 高度，动画从这里向目标高度阻尼插值。
  const provinceLiftValuesRef = useRef<Map<string, number>>(new Map());

  // raisedProvinceIds 的非响应式最新副本，供 requestAnimationFrame 读取而不捕获旧闭包。
  const raisedProvinceIdsRef = useRef<ReadonlySet<string>>(new Set<string>());

  // 当前升降动画的 requestAnimationFrame ID；null 表示没有正在运行的动画循环。
  const animationFrameRef = useRef<number | null>(null);

  // 上一帧时间戳，计算 delta 时限制最大步长，避免切后台后模型突然跳跃。
  const lastAnimationTimeRef = useRef<number | null>(null);

  // GeoJSON 解析完成后只创建一次挤出几何，避免每次点击省份都重新三角剖分。
  const mapModel = useMemo(
    () => (geoJson ? buildMapModel(geoJson) : null),
    [geoJson],
  );

  // 四个材质在所有省份之间复用，降低 35 个省份同时渲染时的材质和 GPU 状态切换。
  const materials = useMemo<IMapMaterials>(() => {
    const hasTexture = mapTexture !== null;
    // 不把 undefined 传给 Three.js 材质参数，避免资源尚未加载时产生控制台警告。
    const mapProperties = mapTexture ? { map: mapTexture } : {};
    const activeMapProperties = mapTexture
      ? { map: mapTexture, emissiveMap: mapTexture }
      : {};

    return {
      top: new MeshStandardMaterial({
        // 有贴图时用白色作为乘算基色，尽量保留 china-map-bg.png 原色；无贴图时使用蓝色兜底。
        color: hasTexture ? "#ffffff" : "#126db9",
        ...mapProperties,
        // 较低金属度让省份更像发光材质而不是金属板。
        metalness: 0.08,
        // 0.7 的粗糙度降低高光反射，避免贴图细节被强烈反光覆盖。
        roughness: 0.7,
      }),
      topActive: new MeshStandardMaterial({
        // 升起省份的顶面使用更亮的基色，和未选中省份形成层级。
        color: hasTexture ? "#d8f7ff" : "#35c8ff",
        // emissive 是不依赖灯光方向的自发光颜色，用来突出当前省份。
        emissive: "#0089c9",
        // 自发光强度为 0.45，避免高亮完全盖住地图贴图。
        emissiveIntensity: 0.45,
        ...activeMapProperties,
        // 选中顶面略提高金属度和降低粗糙度，形成更明显的立体高光。
        metalness: 0.12,
        roughness: 0.58,
      }),
      side: new MeshStandardMaterial({
        // 侧面没有单独贴图，使用深蓝色表现挤出后的立体阴影。
        color: "#0b5594",
        metalness: 0.18,
        roughness: 0.52,
      }),
      sideActive: new MeshStandardMaterial({
        // 升起省份的侧面使用亮蓝色，让高度变化在地图上更容易辨认。
        color: "#18b6ef",
        emissive: "#006fa8",
        // 侧面自发光比顶面弱，保留方向光带来的厚度阴影。
        emissiveIntensity: 0.34,
        metalness: 0.2,
        roughness: 0.42,
      }),
    };
  }, [mapTexture]);

  /** 几何模型替换或页面卸载时释放 GPU 几何资源。 */
  useEffect(() => {
    return () => {
      mapModel?.provinces.forEach((province) => {
        province.geometries.forEach((geometry) => geometry.dispose());
      });
    };
  }, [mapModel]);

  /** 材质替换或页面卸载时释放材质对象；贴图由加载 effect 单独负责释放。 */
  useEffect(() => {
    return () => {
      materials.top.dispose();
      materials.topActive.dispose();
      materials.side.dispose();
      materials.sideActive.dispose();
    };
  }, [materials]);

  /** 让动画循环读取最新的 Set，而不是捕获点击前的旧闭包。 */
  useEffect(() => {
    raisedProvinceIdsRef.current = raisedProvinceIds;
  }, [raisedProvinceIds]);

  /** 读取 public/china.json；卸载时中止下载，并忽略已进入 JSON 解析阶段的迟到结果。 */
  useEffect(() => {
    let cancelled = false;
    const request = new AbortController();

    const loadGeoJson = async (): Promise<void> => {
      try {
        const response = await fetch(GEO_JSON_URL, { signal: request.signal });
        if (!response.ok) {
          throw new Error(`GeoJSON 请求失败：${response.status}`);
        }

        const payload: unknown = await response.json();
        const parsed = parseGeoJson(payload);
        if (!parsed) throw new Error("GeoJSON 数据结构无效");

        if (!cancelled) setGeoJson(parsed);
      } catch {
        if (!cancelled) setGeoJsonError(true);
      }
    };

    void loadGeoJson();
    return () => {
      cancelled = true;
      request.abort();
    };
  }, []);

  /**
   * 加载地图和圆环贴图。
   * 使用 allSettled 让其中一张图片失败时另一张仍然可以显示，并为用户保留可见的错误状态。
   */
  useEffect(() => {
    let cancelled = false;
    const loadedTextures: Texture[] = [];
    const loader = new TextureLoader();

    /**
     * 使用同一个 TextureLoader 请求一张图片，并在卸载竞态下主动释放结果。
     * @param url public 目录资源的浏览器 URL。
     * @returns 完成请求的纹理 Promise。
     */
    const loadTexture = (url: string): Promise<Texture> =>
      new Promise<Texture>((resolve, reject) => {
        loader.load(
          url,
          (texture) => {
            if (cancelled) {
              disposeTexture(texture);
              reject(new Error("地图页面已卸载"));
              return;
            }

            loadedTextures.push(texture);
            resolve(texture);
          },
          undefined,
          () => reject(new Error(`贴图加载失败：${url}`)),
        );
      });

    const mapPromise = loadTexture(MAP_TEXTURE_URL).then(configureMapTexture);
    const circlePromise = loadTexture(CIRCLE_TEXTURE_URL).then(
      configureCircleTexture,
    );

    void Promise.allSettled([mapPromise, circlePromise]).then(
      ([mapResult, circleResult]) => {
        if (cancelled) return;

        const mapLoaded = mapResult.status === "fulfilled";
        const circleLoaded = circleResult.status === "fulfilled";
        if (mapLoaded) setMapTexture(mapResult.value);
        if (circleLoaded) setCircleTexture(circleResult.value);

        if (mapLoaded && circleLoaded) setAssetState("ready");
        else if (mapLoaded || circleLoaded) setAssetState("partial");
        else setAssetState("error");
      },
    );

    return () => {
      cancelled = true;
      loadedTextures.forEach((texture) => disposeTexture(texture));
    };
  }, []);

  /** Canvas 创建后设置 sRGB 输出，并保留 renderer 供贴图加载完成后继续优化采样质量。 */
  const handleRendererCreated = useCallback(
    ({ gl }: { gl: WebGLRenderer }): void => {
      rendererRef.current = gl;
      configureRenderer(gl);
    },
    [],
  );

  /**
   * 贴图可能晚于 Canvas 完成加载，所以单独在纹理状态变化后设置各向异性过滤。
   * 数值限制为 4，避免在高分辨率设备上为了一个 Demo 消耗过多显存。
   */
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    const maxAnisotropy = getClampedAnisotropy(renderer, 4);
    [mapTexture, circleTexture].forEach((texture) => {
      if (texture) {
        texture.anisotropy = Math.max(1, maxAnisotropy);
        texture.needsUpdate = true;
      }
    });
  }, [circleTexture, mapTexture]);

  /**
   * 使用普通 requestAnimationFrame 驱动省份升降。
   * 省份升降逻辑集中在页面中，不需要为每个省份增加独立的动画 Hook。
   */
  const animateProvinceLifts = useCallback(
    function animateProvinceLiftsFrame(timestamp: number): void {
      const previousTimestamp = lastAnimationTimeRef.current ?? timestamp;
      const delta = Math.min(
        0.05,
        Math.max(0, (timestamp - previousTimestamp) / 1000),
      );
      lastAnimationTimeRef.current = timestamp;

      let animating = false;
      mapModel?.provinces.forEach((province) => {
        const group = provinceGroupRefs.current.get(province.id);
        if (!group) return;

        const current = provinceLiftValuesRef.current.get(province.id) ?? 0;
        const target = raisedProvinceIdsRef.current.has(province.id)
          ? PROVINCE_LIFT_HEIGHT
          : 0;
        const next = MathUtils.damp(current, target, 11, delta);
        provinceLiftValuesRef.current.set(province.id, next);
        group.position.y = next;

        if (Math.abs(next - target) > 0.001) animating = true;
      });

      if (animating) {
        animationFrameRef.current = requestAnimationFrame(
          animateProvinceLiftsFrame,
        );
      } else {
        animationFrameRef.current = null;
        lastAnimationTimeRef.current = null;
      }
    },
    [mapModel],
  );

  /** 在已有动画未结束时不重复创建 RAF，避免连续点击造成多条动画循环。 */
  const startProvinceLiftAnimation = useCallback((): void => {
    if (animationFrameRef.current !== null) return;
    lastAnimationTimeRef.current = null;
    animationFrameRef.current = requestAnimationFrame(animateProvinceLifts);
  }, [animateProvinceLifts]);

  /** 页面卸载时取消 RAF，防止回调继续访问已经销毁的 Three.js group。 */
  useEffect(() => {
    return () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, []);

  /** 点击省份时复制 Set 切换状态，并启动平滑升降动画。 */
  const toggleProvince = useCallback(
    (provinceId: string): void => {
      setRaisedProvinceIds((current) => {
        const next = new Set(current);
        if (next.has(provinceId)) next.delete(provinceId);
        else next.add(provinceId);
        return next;
      });
      setLastSelectedProvinceId(provinceId);
      setSelectedPoint(null);
      startProvinceLiftAnimation();
    },
    [startProvinceLiftAnimation],
  );

  /**
   * 根据地图尺寸限制 OrbitControls 的平移。
   * 通过同步移动 camera 和 target 保持镜头方向不变，只限制地图在 X/Z 平面内越界。
   */
  const handleControlsChange = useCallback((): void => {
    const controls = controlsRef.current;
    if (!controls || isClampingRef.current) return;

    const limits = getPanLimits(controls.object, controls.target);
    const target = controls.target;
    const nextX = clamp(target.x, -limits.x, limits.x);
    const nextZ = clamp(target.z, -limits.z, limits.z);
    const deltaX = nextX - target.x;
    const deltaY = -target.y;
    const deltaZ = nextZ - target.z;

    if (
      Math.abs(deltaX) < 0.0001 &&
      Math.abs(deltaY) < 0.0001 &&
      Math.abs(deltaZ) < 0.0001
    ) {
      return;
    }

    isClampingRef.current = true;
    target.set(nextX, 0, nextZ);
    controls.object.position.x += deltaX;
    controls.object.position.y += deltaY;
    controls.object.position.z += deltaZ;
    controls.update();
    isClampingRef.current = false;
  }, []);

  /**
   * 显式恢复相机位置、target 和 zoom，不清除已经升起的省份状态。
   * 相比只调用 OrbitControls.reset，这种方式不会受到控制器实例保存时机的影响。
   */
  const resetView = useCallback((): void => {
    const controls = controlsRef.current;
    if (!controls) return;

    const previousDamping = controls.enableDamping;
    // 暂时关闭阻尼并连续同步两次，清掉拖拽残留的 panOffset/sphericalDelta。
    controls.enableDamping = false;
    controls.object.position.set(...INITIAL_CAMERA_POSITION);
    controls.object.zoom = 1;
    controls.object.updateProjectionMatrix();
    controls.target.set(...INITIAL_CAMERA_TARGET);
    controls.update();

    controls.object.position.set(...INITIAL_CAMERA_POSITION);
    controls.object.zoom = 1;
    controls.object.updateProjectionMatrix();
    controls.target.set(...INITIAL_CAMERA_TARGET);
    controls.update();
    controls.saveState();
    controls.enableDamping = previousDamping;
  }, []);

  /**
   * ref 回调发生在 Drei 已经把 target 等属性应用到控制器之后。
   * 因此只在实例挂载时保存一次，避免页面其他 state 更新时覆盖真正的初始视角。
   */
  const handleControlsRef = useCallback(
    (controls: IMapControlsApi | null): void => {
      controlsRef.current = controls;
      if (controls) controls.saveState();
    },
    [],
  );

  const selectedProvince = mapModel?.provinces.find(
    (province) => province.id === lastSelectedProvinceId,
  );
  const pointCount = mapModel?.provinces.reduce((total: number, province: IProvinceMesh): number => total + province.points.length, 0) ?? 0;
  const closePoint = (): void => {
    if (selectedPoint) document.getElementById(`map-point-${selectedPoint.id}`)?.focus({ preventScroll: true });
    setSelectedPoint(null);
  };
  const provinceCount = mapModel?.provinces.length ?? 35;
  const statusText = geoJsonError
    ? "GeoJSON 加载失败"
    : !mapModel
      ? "正在解析地图"
      : assetState === "loading"
        ? "正在加载贴图"
        : assetState === "ready"
          ? "地图资源就绪"
          : assetState === "partial"
            ? "部分贴图不可用"
            : "贴图加载失败";

  return (
    <section className={styles.container} aria-label="中国三维地图" onKeyDown={(event): void => { if (event.key === "Escape" && selectedPoint) closePoint(); }}>
      {/*
       * Canvas 参数说明：camera 使用 [x,y,z] 位置、fov 视野角、near/far 裁剪范围；
       * dpr={[1,1.75]} 限制高 DPI 绘制缓冲区；gl 的 antialias/alpha/powerPreference
       * 控制抗锯齿、透明背景和 GPU 选择；onCreated 保存 renderer 供贴图优化使用。
       */}
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        aria-label="可交互中国三维地图"
        camera={{
          // 相机位置 [x, y, z]：从地图前上方俯视，和 INITIAL_CAMERA_POSITION 保持一致。
          position: INITIAL_CAMERA_POSITION,
          // 垂直视野角，单位是度；较小的值让地图轮廓更集中，减少边缘变形。
          fov: 43,
          // 近裁剪面，避免相机靠近地图时出现前方几何被截断。
          near: 0.1,
          // 远裁剪面，覆盖最大缩放距离、圆环背景和地图灯光范围。
          far: 100,
        }}
        dpr={DEFAULT_CANVAS_DPR}
        gl={DEFAULT_CANVAS_GL}
        onCreated={handleRendererCreated}
        fallback={
          <div className={styles.canvasFallback} role="alert">
            当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
          </div>
        }
      >
        {/* attach=background 把颜色写入 Scene.background；args[0] 是场景的十六进制背景色。 */}
        <color attach="background" args={["#061323"]} />

        {/*
         * 环境光的 intensity=1.45 负责整体基础亮度，不产生方向阴影。
         * 第一束方向光从 [5,14,8] 照向原点，强度 3.2，突出顶面和侧面厚度；
         * 第二束从左后方补光，强度 1.2、颜色偏蓝，用来避免背光侧完全变黑。
         */}
        <ambientLight intensity={1.45} />
        <directionalLight
          position={[5, 14, 8]}
          intensity={3.2}
          color="#d9f5ff"
        />
        <directionalLight
          position={[-8, 6, -7]}
          intensity={1.2}
          color="#347dff"
        />

        {/* 所有几何都位于同一个水平地图平面，圆环放在地图下方形成科技感背景。 */}
        <group>
          {/*
           * 圆环 mesh 参数：position 的 y=-0.3 让它低于省份底面；rotation 绕 X 轴 -90°
           * 使平面与地图 XZ 面平行；renderOrder=-1 让它作为背景先绘制。
           */}
          <mesh
            position={[0, -0.3, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            renderOrder={-1}
          >
            {/* args 是 [宽, 高]，使用 CIRCLE_SIZE 保证圆环覆盖地图但不大幅超出。 */}
            <planeGeometry args={[CIRCLE_SIZE, CIRCLE_SIZE]} />
            {/*
             * map 指向透明圆环贴图；transparent 开启 alpha 混合；
             * opacity=0.64 控制装饰亮度；depthWrite=false 避免透明背景写入深度；
             * DoubleSide 保证从地图上方和极端拖拽角度都能看到平面；toneMapped=false 保留贴图原色。
             */}
            <meshBasicMaterial
              map={circleTexture}
              transparent
              opacity={0.64}
              depthWrite={false}
              side={DoubleSide}
              toneMapped={false}
            />
          </mesh>

          {mapModel?.provinces.map((province) => {
            const isRaised = raisedProvinceIds.has(province.id);
            const material: [MeshStandardMaterial, MeshStandardMaterial] =
              isRaised
                ? [materials.topActive, materials.sideActive]
                : [materials.top, materials.side];

            return (
              <group
                key={province.id}
                ref={(group) => {
                  if (group) provinceGroupRefs.current.set(province.id, group);
                  else provinceGroupRefs.current.delete(province.id);
                }}
              >
                {province.geometries.map((geometry, geometryIndex) => {
                  // 省份 mesh 参数：geometry 复用已挤出的几何；material 数组按顶面/侧面顺序
                  // 绑定材质；castShadow=false 关闭阴影投射，receiveShadow 保留受光计算；
                  // name 用省份名称辅助调试，onClick 切换当前省份的升起状态。
                  return (
                    <mesh
                      key={`${province.id}-${geometryIndex}`}
                      name={province.name}
                      geometry={geometry}
                      material={material}
                      castShadow={false}
                      receiveShadow
                      onClick={(event) => {
                        // 阻止事件继续穿透到相邻省份，保证一次点击只切换当前要素。
                        event.stopPropagation();
                        if (event.delta > 3) return;
                        toggleProvince(province.id);
                      }}
                    />
                  );
                })}
                {province.points.map(({ point, position }) => <MapPointMarker
                  key={point.id}
                  point={point}
                  position={position}
                  selected={selectedPoint?.id === point.id}
                  onSelect={setSelectedPoint}
                />)}
              </group>
            );
          })}
        </group>

        {/*
         * 控制器参数说明：
         * - enableRotate=false 禁止绕 X/Z 旋转，保持地图平面朝向稳定；
         * - enablePan/enableZoom 开启平移和缩放；
         * - dampingFactor=0.09 提供平滑惯性；
         * - mouseButtons/touches 把鼠标左键、单指映射为平移，把中键/双指映射为缩放平移；
         * - minDistance/maxDistance 使用页面常量限制相机远近；
         * - onChange 每次相机变化时校正地图边缘。
         */}
        <OrbitControls
          ref={handleControlsRef}
          makeDefault
          enableDamping
          dampingFactor={0.09}
          enableRotate={false}
          enablePan
          enableZoom
          mouseButtons={{
            LEFT: MOUSE.PAN,
            MIDDLE: MOUSE.DOLLY,
            RIGHT: MOUSE.PAN,
          }}
          screenSpacePanning
          touches={{
            ONE: TOUCH.PAN,
            TWO: TOUCH.DOLLY_PAN,
          }}
          minDistance={MIN_CAMERA_DISTANCE}
          maxDistance={MAX_CAMERA_DISTANCE}
          onChange={handleControlsChange}
        />
      </Canvas>

      {/* 暗角只提升文字对比度，不拦截 Canvas 的拖拽和点击事件。 */}
      <div className={styles.vignette} aria-hidden="true" />

      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>GEOSPATIAL / 3D MAP</p>
          <h1>中国三维地图</h1>
          <p className={styles.subtitle}>
            点击光点查看城市信息，点击省份切换升降；拖拽平移，滚轮缩放。
          </p>
        </div>
        <div
          className={styles.status}
          role="status"
          aria-live="polite"
          data-state={
            geoJsonError || assetState === "error" ? "error" : assetState
          }
        >
          <span className={styles.statusDot} aria-hidden="true" />
          <span>{statusText}</span>
        </div>
      </header>

      <div className={styles.pointLegend} aria-label="点位图例">
        <span>{pointCount} 个演示点位</span>
        <span><i />正常</span><span><i data-status="warning" />告警</span>
      </div>

      {selectedPoint && <aside className={styles.pointPanel} aria-label="点位信息">
        <div className={styles.pointPanelHeader}>
          <p className={styles.panelKicker}>点位信息 · 模拟数据</p>
          <button type="button" className={styles.pointClose} onClick={closePoint} aria-label="关闭点位信息">×</button>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <h2>{selectedPoint.name}</h2>
          <span className={styles.pointStatus} data-status={selectedPoint.status}>{selectedPoint.status === "warning" ? "模拟告警" : "模拟正常"}</span>
          <dl className={styles.pointDetails}>
            <div><dt>所在城市</dt><dd>{selectedPoint.city}</dd></div>
            <div><dt>设备数量</dt><dd>{selectedPoint.deviceCount} 台</dd></div>
            <div><dt>经度</dt><dd>{selectedPoint.longitude.toFixed(4)}° E</dd></div>
            <div><dt>纬度</dt><dd>{selectedPoint.latitude.toFixed(4)}° N</dd></div>
          </dl>
          <p className={styles.pointDescription}>{selectedPoint.description}</p>
        </div>
      </aside>}

      <aside className={styles.infoPanel} aria-live="polite">
        <p className={styles.panelKicker}>PROVINCE INTERACTION</p>
        <h2>{selectedProvince?.name ?? "选择一个省份"}</h2>
        <p>
          {selectedProvince
            ? raisedProvinceIds.has(selectedProvince.id)
              ? "当前省份已升起，点击它可以落回地图。"
              : "当前省份已落回，点击它可以再次升起。"
            : `地图共有 ${provinceCount} 个可交互区域，点击任意省份查看立体效果。`}
        </p>
        <div className={styles.readouts}>
          <span>
            已升起 <b>{raisedProvinceIds.size}</b>
          </span>
          <span>
            厚度 <b>{MAP_THICKNESS.toFixed(2)}</b>
          </span>
        </div>
      </aside>

      <div className={styles.toolbar} role="toolbar" aria-label="地图控制">
        <span className={styles.gestureHint}>拖拽平移 · 滚轮缩放</span>
        <button type="button" className={styles.resetButton} onClick={resetView}>
          <span aria-hidden="true">↺</span>
          <span>重置视角</span>
        </button>
      </div>
    </section>
  );
}

export default ChinaMap;
