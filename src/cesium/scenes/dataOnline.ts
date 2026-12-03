import {
  Cartesian3, ImageryLayer, WebMapServiceImageryProvider, WebMapTileServiceImageryProvider, WebMercatorTilingScheme,
} from "cesium";
import type { Viewer } from "cesium";
import { createDataRequestGuard } from "../dataRequests";
import type { ExampleSession } from "../types";

const LAYER = "BlueMarble_ShadedRelief_Bathymetry";
const WMS_URL = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi";
const WMTS_ROOT = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${LAYER}/default/GoogleMapsCompatible_Level8`;
const WMS_PROBE = `${WMS_URL}?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1&LAYERS=${LAYER}&STYLES=&FORMAT=image/jpeg&SRS=EPSG:4326&BBOX=-180,-90,180,90&WIDTH=512&HEIGHT=256`;

/** 图层、矩阵集与地址依据 NASA GIBS 公开 GetCapabilities（2026-09-09 核实）。 */
function createProvider(wmts: boolean): WebMapServiceImageryProvider | WebMapTileServiceImageryProvider {
  const credit = "NASA EOSDIS GIBS · Blue Marble";
  return wmts ? new WebMapTileServiceImageryProvider({
    url: `${WMTS_ROOT}/{TileMatrix}/{TileRow}/{TileCol}.jpeg`,
    layer: LAYER, style: "default", format: "image/jpeg", tileMatrixSetID: "GoogleMapsCompatible_Level8",
    tilingScheme: new WebMercatorTilingScheme(), tileWidth: 256, tileHeight: 256, maximumLevel: 8, credit,
  }) : new WebMapServiceImageryProvider({
    url: WMS_URL, layers: LAYER, parameters: { format: "image/jpeg", transparent: false, version: "1.1.1" },
    srs: "EPSG:4326", maximumLevel: 7, enablePickFeatures: false, credit,
  });
}

/** 保留本地底图，以显式联网按钮演示两种标准影像服务，并支持随时取消或重试。 */
export function setupOnlineData(id: string, viewer: Viewer, report: (message: string) => void): ExampleSession {
  const wmts = id === "wmts";
  const protocol = wmts ? "WMTS" : "WMS";
  let disposed = false;
  let opacity = 1;
  let online: ImageryLayer | undefined;
  let removeError: (() => void) | undefined;
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const requests = createDataRequestGuard(active);
  const clearLayer = (): void => {
    removeError?.();
    removeError = undefined;
    if (online && !viewer.isDestroyed()) viewer.imageryLayers.remove(online, true);
    online = undefined;
  };
  const load = async (): Promise<void> => {
    const request = requests.begin();
    if (!request) return;
    report(`正在连接 NASA GIBS 公开 ${protocol}，此操作需要网络…`);
    try {
      // 先验证真实影像响应，避免服务返回的 XML 错误页被当成瓦片挂载。
      const response = await fetch(wmts ? `${WMTS_ROOT}/0/0/0.jpeg` : WMS_PROBE, { signal: request.signal });
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) {
        throw new Error(`服务未返回影像（HTTP ${response.status}）`);
      }
      await response.blob();
      if (!request.isCurrent()) return;
      clearLayer();
      const provider = createProvider(wmts);
      const layer = new ImageryLayer(provider);
      removeError = provider.errorEvent.addEventListener((): void => {
        // 旧图层迟到的错误不能隐藏用户随后加载成功的新图层。
        if (!active() || online !== layer) return;
        layer.show = false;
        report(`公开 ${protocol} 瓦片加载失败，已显示本地地球；可点击加载按钮重试。`);
        viewer.scene.requestRender();
      });
      online = layer;
      viewer.imageryLayers.add(layer);
      online.alpha = opacity;
      viewer.scene.requestRender();
      report(`已接入 NASA GIBS ${protocol}：Blue Marble 影像。${wmts ? "EPSG:3857，矩阵级别 0–8。" : "WMS 1.1.1，EPSG:4326。"}底图为公开影像，非实时观测。`);
    } catch (error: unknown) {
      if (request.isCurrent()) {
        if (online) online.show = false;
        report(`${protocol} 连接失败，本地地球仍可使用：${error instanceof Error ? error.message : "网络不可用"}`);
        viewer.scene.requestRender();
      }
    } finally {
      request.finish();
    }
  };
  report(`当前为本地地球。点击“加载公开 ${protocol}”连接 NASA GIBS；在线图层需要网络。`);
  return {
    actions: [
      { label: `加载公开 ${protocol}`, run: (): void => { void load(); } },
      { label: "显示本地地球", run: (): void => {
        if (!active()) return;
        requests.cancel();
        clearLayer();
        report(`已显示本地地球；可再次加载公开 ${protocol}。`);
        viewer.scene.requestRender();
      } },
      { label: "定位中国", run: (): void => { if (active()) viewer.camera.setView({ destination: Cartesian3.fromDegrees(105, 30, 5_000_000) }); } },
    ],
    sliders: [{ id: "online-opacity", label: "在线层透明度", min: 0, max: 1, step: 0.05, value: 1, onChange: (value: number): void => {
      opacity = value;
      if (active() && online) { online.alpha = value; viewer.scene.requestRender(); }
    } }],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      requests.dispose();
      clearLayer();
    },
  };
}
