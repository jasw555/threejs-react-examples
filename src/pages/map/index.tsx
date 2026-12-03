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

const GEO_JSON_URL = `${import.meta.env.BASE_URL}china.json`;

const MAP_TEXTURE_URL = `${import.meta.env.BASE_URL}images/china-map-bg.png`;

const CIRCLE_TEXTURE_URL = `${import.meta.env.BASE_URL}images/circle.png`;

/** 投影范围按 china-map-bg.png 的原始宽高比对齐。 */
const MAP_TEXTURE_ASPECT = 3840 / 3744;

const MAP_WORLD_WIDTH = 14;

const MAP_WORLD_HEIGHT = MAP_WORLD_WIDTH / MAP_TEXTURE_ASPECT;

const MAP_THICKNESS = 0.38;

const ISLAND_THICKNESS = 0.008;

const PROVINCE_LIFT_HEIGHT = 0.82;

const CIRCLE_SIZE = 18.5;

const MIN_CAMERA_DISTANCE = 8.5;

const MAX_CAMERA_DISTANCE = 29;

const INITIAL_CAMERA_POSITION: [number, number, number] = [0, 12.5, 14.5];

const INITIAL_CAMERA_TARGET: [number, number, number] = [0, 0, 0];

interface IMapBounds {
  minLongitude: number;
  maxLongitude: number;
  minLatitude: number;
  maxLatitude: number;
}

interface IProvinceMesh {
  id: string;
  name: string;
  /** 同一省份的主岛和离岛共用一个 Group，一起拾取和升降。 */
  geometries: ExtrudeGeometry[];
  points: { point: MapPoint; position: [number, number, number] }[];
}

interface IMapModel {
  provinces: IProvinceMesh[];
}

interface IMapMaterials {
  top: MeshStandardMaterial;
  topActive: MeshStandardMaterial;
  side: MeshStandardMaterial;
  sideActive: MeshStandardMaterial;
}

interface IMapControlsApi {
  enableDamping: boolean;
  saveState: () => void;
  update: () => void;
  target: Vector3;
  object: PerspectiveCamera | OrthographicCamera;
}

type TAssetState = "loading" | "ready" | "partial" | "error";

function getPolygons(geometry: TGeoGeometry): TPolygonCoordinates[] {
  return geometry.type === "Polygon"
    ? [geometry.coordinates]
    : geometry.coordinates;
}

function forEachCoordinate(
  feature: IGeoFeature,
  visitor: (coordinate: TCoordinate) => void,
): void {
  getPolygons(feature.geometry).forEach((polygon) => {
    polygon.forEach((ring) => ring.forEach(visitor));
  });
}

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

function projectLatitude(latitude: number): number {
  // 将纬度限制在 Web Mercator 的可见范围，避免两极投影发散。
  const safeLatitude = clamp(latitude, -85.05112878, 85.05112878);
  const radians = (safeLatitude * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + radians / 2));
}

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

/** 用经纬度平面上的鞋带面积比较岛屿大小，选出海南主岛。 */
function calculateRingArea(ring: TLinearRing): number {
  if (ring.length < 3) return 0;

  const area = ring.reduce((sum, [longitude, latitude], index) => {
    const next = ring[(index + 1) % ring.length];
    return sum + longitude * next[1] - next[0] * latitude;
  }, 0);

  return Math.abs(area) / 2;
}

function calculatePolygonArea(polygon: TPolygonCoordinates): number {
  return polygon[0] ? calculateRingArea(polygon[0]) : 0;
}

function createProvinceGeometries(
  feature: IGeoFeature,
  bounds: IMapBounds,
): ExtrudeGeometry[] {
  const polygons = getPolygons(feature.geometry);
  const featureId = String(feature.properties.adcode);
  const isHainan = featureId === "460000";
  const isSouthChinaSea = featureId === "100000_JD";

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

  /** 按厚度合并形状，避免每座小岛单独创建几何体。 */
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

    // 海南主岛用常规厚度，离岛和南海诸岛薄一些。
    const depth =
      isSouthChinaSea || (isHainan && index !== mainIslandIndex)
        ? ISLAND_THICKNESS
        : MAP_THICKNESS;
    const shapes = shapeGroups.get(depth) ?? [];
    shapes.push(shape);
    shapeGroups.set(depth, shapes);
  });

  return Array.from(shapeGroups.entries()).map(([depth, shapes]) => {
    /** 挤出方向是局部 +Z，旋转后对应世界 +Y。 */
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

function buildMapModel(collection: IGeoFeatureCollection): IMapModel | null {
  const bounds = calculateBounds(collection.features);
  if (!bounds) return null;

  const provinces: IProvinceMesh[] = [];
  collection.features.forEach((feature, index) => {
    const geometries = createProvinceGeometries(feature, bounds);
    if (geometries.length === 0) return;

    const rawId = feature.properties.adcode ?? `province-${index}`;
    // 数据中的空名称对应南海诸岛。
    const name = feature.properties.name?.trim() || "南海诸岛";
    provinces.push({
      id: String(rawId),
      name,
      geometries,
      points: MAP_POINTS.filter((point: MapPoint): boolean => point.provinceCode === String(rawId)).map((point: MapPoint) => {
        const projected = projectCoordinate([point.longitude, point.latitude], bounds);
        // 地图转到 XZ 平面后，投影的北向对应世界 −Z。
        return { point, position: [projected.x, MAP_THICKNESS + 0.035, -projected.y] };
      }),
    });
  });

  return provinces.length > 0 ? { provinces } : null;
}

function configureMapTexture(texture: Texture): Texture {
  configureTextureSampling(texture, null, { maxAnisotropy: 4 });
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;

  // 挤出面的 UV 是投影坐标，需按全图范围归一化，才能在省界两侧对齐纹理。
  texture.repeat.set(1 / MAP_WORLD_WIDTH, 1 / MAP_WORLD_HEIGHT);
  texture.offset.set(0.5, 0.5);
  texture.needsUpdate = true;
  return texture;
}

function configureCircleTexture(texture: Texture): Texture {
  configureTextureSampling(texture, null, { maxAnisotropy: 4 });
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 放大地图后放宽平移范围，缩小时让全图靠近中心。 */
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
  const panRatio = 0.06 + zoomProgress * 0.34;

  return {
    x: MAP_WORLD_WIDTH * panRatio,
    z: MAP_WORLD_HEIGHT * panRatio,
  };
}

function ChinaMap(): React.JSX.Element {
  const [selectedPoint, setSelectedPoint] = useState<MapPoint | null>(null);
  const [geoJson, setGeoJson] = useState<IGeoFeatureCollection | null>(null);

  const [geoJsonError, setGeoJsonError] = useState(false);

  const [mapTexture, setMapTexture] = useState<Texture | null>(null);

  const [circleTexture, setCircleTexture] = useState<Texture | null>(null);

  const [assetState, setAssetState] = useState<TAssetState>("loading");

  const [raisedProvinceIds, setRaisedProvinceIds] = useState<Set<string>>(
    () => new Set<string>(),
  );

  const [lastSelectedProvinceId, setLastSelectedProvinceId] = useState<
    string | null
  >(null);

  const controlsRef = useRef<IMapControlsApi | null>(null);

  // 修正 target 会再次触发 change，用此标记阻止递归。
  const isClampingRef = useRef(false);

  const rendererRef = useRef<WebGLRenderer | null>(null);

  const provinceGroupRefs = useRef<Map<string, Group>>(new Map());

  const provinceLiftValuesRef = useRef<Map<string, number>>(new Map());

  const raisedProvinceIdsRef = useRef<ReadonlySet<string>>(new Set<string>());

  const animationFrameRef = useRef<number | null>(null);

  const lastAnimationTimeRef = useRef<number | null>(null);

  const mapModel = useMemo(
    () => (geoJson ? buildMapModel(geoJson) : null),
    [geoJson],
  );

  const materials = useMemo<IMapMaterials>(() => {
    const hasTexture = mapTexture !== null;
    const mapProperties = mapTexture ? { map: mapTexture } : {};
    const activeMapProperties = mapTexture
      ? { map: mapTexture, emissiveMap: mapTexture }
      : {};

    return {
      top: new MeshStandardMaterial({
        color: hasTexture ? "#ffffff" : "#126db9",
        ...mapProperties,
        metalness: 0.08,
        roughness: 0.7,
      }),
      topActive: new MeshStandardMaterial({
        color: hasTexture ? "#d8f7ff" : "#35c8ff",
        emissive: "#0089c9",
        emissiveIntensity: 0.45,
        ...activeMapProperties,
        metalness: 0.12,
        roughness: 0.58,
      }),
      side: new MeshStandardMaterial({
        color: "#0b5594",
        metalness: 0.18,
        roughness: 0.52,
      }),
      sideActive: new MeshStandardMaterial({
        color: "#18b6ef",
        emissive: "#006fa8",
        emissiveIntensity: 0.34,
        metalness: 0.2,
        roughness: 0.42,
      }),
    };
  }, [mapTexture]);

  useEffect(() => {
    return () => {
      mapModel?.provinces.forEach((province) => {
        province.geometries.forEach((geometry) => geometry.dispose());
      });
    };
  }, [mapModel]);

  /** 贴图由加载它的 effect 释放，这里只销毁材质。 */
  useEffect(() => {
    return () => {
      materials.top.dispose();
      materials.topActive.dispose();
      materials.side.dispose();
      materials.sideActive.dispose();
    };
  }, [materials]);

  useEffect(() => {
    raisedProvinceIdsRef.current = raisedProvinceIds;
  }, [raisedProvinceIds]);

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

  /** 地图和圆环分别加载，其中一张失败时仍可使用另一张。 */
  useEffect(() => {
    let cancelled = false;
    const loadedTextures: Texture[] = [];
    const loader = new TextureLoader();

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

  const handleRendererCreated = useCallback(
    ({ gl }: { gl: WebGLRenderer }): void => {
      rendererRef.current = gl;
      configureRenderer(gl);
    },
    [],
  );

  /** 纹理与 renderer 的就绪顺序不固定，两者就绪后再按设备设置过滤等级。 */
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

  const startProvinceLiftAnimation = useCallback((): void => {
    if (animationFrameRef.current !== null) return;
    lastAnimationTimeRef.current = null;
    animationFrameRef.current = requestAnimationFrame(animateProvinceLifts);
  }, [animateProvinceLifts]);

  useEffect(() => {
    return () => {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, []);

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

  /** 相机与 target 施加同一平移，限制拖动范围时保持观察方向。 */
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

  const resetView = useCallback((): void => {
    const controls = controlsRef.current;
    if (!controls) return;

    const previousDamping = controls.enableDamping;
    // 暂时关闭阻尼并同步两次，清除上一轮拖拽的惯性。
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

  /** Drei 应用 target 后才保存初始视角，只保存一次。 */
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
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        aria-label="可交互中国三维地图"
        camera={{
          position: INITIAL_CAMERA_POSITION,
          fov: 43,
          near: 0.1,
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
        <color attach="background" args={["#061323"]} />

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

        <group>
          <mesh
            position={[0, -0.3, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            renderOrder={-1}
          >
            <planeGeometry args={[CIRCLE_SIZE, CIRCLE_SIZE]} />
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
                  return (
                    <mesh
                      key={`${province.id}-${geometryIndex}`}
                      name={province.name}
                      geometry={geometry}
                      material={material}
                      castShadow={false}
                      receiveShadow
                      onClick={(event) => {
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
          <p className={styles.panelKicker}>点位信息</p>
          <button type="button" className={styles.pointClose} onClick={closePoint} aria-label="关闭点位信息">×</button>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <h2>{selectedPoint.name}</h2>
          <span className={styles.pointStatus} data-status={selectedPoint.status}>{selectedPoint.status === "warning" ? "告警" : "正常"}</span>
          <dl className={styles.pointDetails}>
            <div><dt>所在城市</dt><dd>{selectedPoint.city}</dd></div>
            <div><dt>设备数量</dt><dd>{selectedPoint.deviceCount} 台</dd></div>
            <div><dt>经度</dt><dd>{selectedPoint.longitude.toFixed(4)}° E</dd></div>
            <div><dt>纬度</dt><dd>{selectedPoint.latitude.toFixed(4)}° N</dd></div>
          </dl>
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
