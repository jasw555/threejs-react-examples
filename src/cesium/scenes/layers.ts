import {
  Cartesian3, Color, ColorMaterialProperty, ConstantProperty, CustomHeightmapTerrainProvider,
  GeographicTilingScheme, GeoJsonDataSource, GridImageryProvider, HeadingPitchRange, Material, Math as CesiumMath, Matrix4,
  OpenStreetMapImageryProvider, SplitDirection, TileCoordinatesImageryProvider, Viewer,
} from "cesium";
import { addCityLabels, DEMO_CITIES, viewChina } from "../sampleData.ts";
import type { ExampleSession } from "../types";

function setupTerrain(viewer: Viewer, report: (message: string) => void): ExampleSession {
  const scene = viewer.scene;
  const original = { provider: viewer.terrainProvider, material: scene.globe.material, lighting: scene.globe.enableLighting, exaggeration: scene.verticalExaggeration };
  let material: Material | undefined;
  let disposed = false;
  const tilingScheme = new GeographicTilingScheme();
  const size = 48;
  viewer.terrainProvider = new CustomHeightmapTerrainProvider({
    width: size, height: size, tilingScheme,
    callback: (x: number, y: number, level: number): Float32Array => {
      const bounds = tilingScheme.tileXYToRectangle(x, y, level);
      const heights = new Float32Array(size * size);
      for (let row = 0; row < size; row += 1) {
        for (let column = 0; column < size; column += 1) {
          const longitude = CesiumMath.toDegrees(bounds.west + (bounds.east - bounds.west) * column / (size - 1));
          const latitude = CesiumMath.toDegrees(bounds.north - (bounds.north - bounds.south) * row / (size - 1));
          const radius = ((longitude - 111) / 0.15) ** 2 + ((latitude - 30) / 0.12) ** 2;
          heights[row * size + column] = 4800 * Math.exp(-radius) * (0.7 + 0.3 * Math.cos(longitude * 65) ** 2);
        }
      }
      return heights;
    },
  });
  viewer.scene.globe.enableLighting = true;
  // 高程色带让离线低分辨率底图下的山地起伏也清晰可辨。
  const ramp = document.createElement("canvas");
  ramp.width = 128;
  ramp.height = 1;
  const context = ramp.getContext("2d");
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 128, 0);
    ["#173b48", "#2c977e", "#a5bc75", "#d8b276", "#f2ede0"].forEach((color: string, index: number): void => gradient.addColorStop(index / 4, color));
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 1);
    material = Material.fromType("ElevationRamp", { image: ramp, minimumHeight: 0, maximumHeight: 4800 });
    viewer.scene.globe.material = material;
  }
  const target = Cartesian3.fromDegrees(111, 30, 1800);
  const focus = (): void => {
    if (viewer.isDestroyed()) return;
    viewer.camera.lookAt(target, new HeadingPitchRange(CesiumMath.toRadians(20), CesiumMath.toRadians(-35), 60_000));
    viewer.camera.lookAtTransform(Matrix4.IDENTITY);
    viewer.scene.requestRender();
  };
  focus();
  report("合成山地；色带表示 0–4800 m 高程，拖动滑块观察夸张效果。");
  return {
    actions: [{ label: "重置视角", run: focus }],
    sliders: [{ id: "exaggeration", label: "地形夸张", min: 1, max: 6, step: 0.1, value: 1, unit: "×", onChange: (value: number): void => { if (disposed || viewer.isDestroyed()) return; scene.verticalExaggeration = value; scene.requestRender(); } }],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      if (!viewer.isDestroyed()) {
        viewer.terrainProvider = original.provider;
        scene.globe.material = original.material;
        scene.globe.enableLighting = original.lighting;
        scene.verticalExaggeration = original.exaggeration;
        scene.requestRender();
      }
      // Globe 只引用外部 Material，销毁 Viewer 也不会替调用者释放其色带纹理。
      if (material && !material.isDestroyed()) material.destroy();
    },
  };
}

async function setupGeoJson(viewer: Viewer): Promise<ExampleSession> {
  const data = { type: "FeatureCollection", features: DEMO_CITIES.slice(0, 4).map((city) => ({
    type: "Feature", properties: { name: `${city.name}演示区域` },
    geometry: { type: "Polygon", coordinates: [[[city.longitude - 0.6, city.latitude - 0.4], [city.longitude + 0.6, city.latitude - 0.4], [city.longitude + 0.3, city.latitude + 0.4], [city.longitude - 0.5, city.latitude + 0.3], [city.longitude - 0.6, city.latitude - 0.4]]] },
  })) };
  const source = await GeoJsonDataSource.load(data, { fill: Color.TURQUOISE.withAlpha(0.75), stroke: Color.WHITE, strokeWidth: 2 });
  if (viewer.isDestroyed()) { source.entities.removeAll(); return {}; }
  await viewer.dataSources.add(source);
  // add 即使接收已完成的 DataSource 也返回 Promise；这一微任务期间 Viewer 仍可能退出。
  if (viewer.isDestroyed()) { source.entities.removeAll(); return {}; }
  for (const entity of source.entities.values) {
    if (entity.polygon) entity.polygon.extrudedHeight = new ConstantProperty(50_000);
  }
  viewChina(viewer);
  let warm = false;
  let disposed = false;
  return {
    actions: [{ label: "切换填充色", run: (): void => {
      if (disposed || viewer.isDestroyed()) return;
      warm = !warm;
      for (const entity of source.entities.values) if (entity.polygon) entity.polygon.material = new ColorMaterialProperty((warm ? Color.ORANGE : Color.TURQUOISE).withAlpha(0.75));
    } }],
    sliders: [{ id: "height", label: "拉伸高度", min: 0, max: 200_000, step: 5000, value: 50_000, unit: "m", onChange: (value: number): void => {
      if (disposed || viewer.isDestroyed()) return;
      for (const entity of source.entities.values) if (entity.polygon) entity.polygon.extrudedHeight = new ConstantProperty(value);
    } }],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      if (!viewer.isDestroyed()) { viewer.dataSources.remove(source, true); viewer.scene.requestRender(); }
      source.entities.removeAll();
    },
  };
}

/** 图层由 Viewer 的集合持有；外部材质和在线服务事件须由会话单独释放。 */
export async function setupLayers(id: string, viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  if (id === "terrain") return setupTerrain(viewer, report);
  if (id === "geojson") return setupGeoJson(viewer);
  if (id === "globe") {
    addCityLabels(viewer);
    return { actions: [{ label: "定位中国", run: (): void => { viewer.camera.flyTo({ destination: Cartesian3.fromDegrees(105, 30, 6_500_000) }); } }, { label: "全球视角", run: (): void => { viewer.camera.flyTo({ destination: Cartesian3.fromDegrees(105, 30, 22_000_000) }); } }] };
  }
  const base = viewer.imageryLayers.get(0);
  if (id === "imagery") {
    let online: ReturnType<typeof viewer.imageryLayers.addImageryProvider> | undefined;
    let onlineFailed = false;
    let removeErrorListener: (() => void) | undefined;
    let disposed = false;
    const original = { brightness: base.brightness, alpha: base.alpha };
    return {
      actions: [
        { label: "本地自然地球", run: (): void => { if (disposed || viewer.isDestroyed()) return; if (online) online.show = false; viewer.scene.requestRender(); report("当前使用随 Cesium 安装的本地自然地球影像。放大后为低分辨率底图。"); } },
        { label: "OpenStreetMap", run: (): void => {
          if (disposed || viewer.isDestroyed()) return;
          if (online && onlineFailed) {
            // Cesium 会把失败瓦片记为 FAILED；show=false/true 不会清空该缓存。
            // 用户明确重试时替换图层和 provider，同时撤掉旧监听；正常显隐仍复用原层。
            removeErrorListener?.();
            removeErrorListener = undefined;
            viewer.imageryLayers.remove(online, true);
            online = undefined;
          }
          if (!online) {
            onlineFailed = false;
            const provider = new OpenStreetMapImageryProvider({ url: "https://tile.openstreetmap.org/", maximumLevel: 19 });
            removeErrorListener = provider.errorEvent.addEventListener((): void => {
              if (disposed || viewer.isDestroyed() || !online || online.isDestroyed()) return;
              onlineFailed = true;
              report("在线地图暂时不可用，已显示本地底图；可再次点击 OpenStreetMap 重试。");
              online.show = false;
              viewer.scene.requestRender();
            });
            online = viewer.imageryLayers.addImageryProvider(provider);
            online.brightness = base.brightness;
            online.alpha = base.alpha;
          }
          online.show = true;
          viewer.scene.requestRender();
          report("OpenStreetMap 在线底图需要网络；数据署名保留在画布底部。");
        } },
      ],
      dispose: (): void => {
        if (disposed) return;
        disposed = true;
        removeErrorListener?.();
        if (!viewer.isDestroyed()) {
          if (online) viewer.imageryLayers.remove(online, true);
          if (!base.isDestroyed()) { base.brightness = original.brightness; base.alpha = original.alpha; }
          viewer.scene.requestRender();
        }
      },
      sliders: [
        { id: "brightness", label: "亮度", min: 0.2, max: 2, step: 0.05, value: 1, onChange: (value: number): void => { base.brightness = value; if (online) online.brightness = value; } },
        { id: "alpha", label: "透明度", min: 0, max: 1, step: 0.05, value: 1, onChange: (value: number): void => { base.alpha = value; if (online) online.alpha = value; } },
      ],
    };
  }
  const grid = viewer.imageryLayers.addImageryProvider(new GridImageryProvider({ cells: 4, color: Color.CYAN.withAlpha(0.7), backgroundColor: Color.TRANSPARENT, glowColor: Color.TRANSPARENT }));
  if (id === "split") {
    grid.splitDirection = SplitDirection.RIGHT;
    viewer.scene.splitPosition = 0.5;
    return { sliders: [{ id: "split", label: "卷帘位置", min: 0, max: 1, step: 0.01, value: 0.5, onChange: (value: number): void => { viewer.scene.splitPosition = value; } }] };
  }
  const coordinates = viewer.imageryLayers.addImageryProvider(new TileCoordinatesImageryProvider());
  coordinates.show = false;
  return { actions: [{ label: "切换瓦片坐标", run: (): void => { coordinates.show = !coordinates.show; } }, { label: "切换经纬网", run: (): void => { grid.show = !grid.show; } }] };
}
