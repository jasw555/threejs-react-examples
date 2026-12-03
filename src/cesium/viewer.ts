import {
  Cartesian3, ImageryLayer, TileMapServiceImageryProvider, Viewer,
} from "cesium";

declare global {
  interface Window { CESIUM_BASE_URL?: string }
}

export const CESIUM_ASSET_URL = new URL(`${import.meta.env.BASE_URL}cesium/`, document.baseURI).href;

/** 底图和 Worker 都从站点子目录加载。Viewer 按需渲染，动画场景自行请求后续帧。 */
export function createViewer(container: HTMLDivElement, report: (message: string) => void): Viewer {
  window.CESIUM_BASE_URL = CESIUM_ASSET_URL;
  const baseLayer = ImageryLayer.fromProviderAsync(
    TileMapServiceImageryProvider.fromUrl(`${CESIUM_ASSET_URL}Assets/Textures/NaturalEarthII`),
  );
  baseLayer.errorEvent.addEventListener((): void => report("本地底图加载失败，请检查 cesium 静态资源是否部署完整。"));
  const viewer = new Viewer(container, {
    baseLayer, baseLayerPicker: false, geocoder: false,
    animation: false, timeline: false, homeButton: false,
    sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
    infoBox: false, selectionIndicator: true, shouldAnimate: false,
    showRenderLoopErrors: false,
    requestRenderMode: true, maximumRenderTimeChange: Infinity,
    contextOptions: { webgl: { alpha: false } },
  });
  viewer.resolutionScale = Math.min(window.devicePixelRatio, 1.5);
  viewer.scene.globe.depthTestAgainstTerrain = false;
  viewer.camera.setView({ destination: Cartesian3.fromDegrees(105, 30, 22_000_000) });
  return viewer;
}
