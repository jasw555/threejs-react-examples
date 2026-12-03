import {
  Cartesian3, ImageryLayer, TileMapServiceImageryProvider, Viewer,
} from "cesium";

declare global {
  interface Window { CESIUM_BASE_URL?: string }
}

export const CESIUM_ASSET_URL = new URL(`${import.meta.env.BASE_URL}cesium/`, document.baseURI).href;

/**
 * 统一创建无需 token 的 Viewer：NaturalEarthII、Worker 和纹理由构建复制到同一本地路径。
 * 底图 provider 异步就绪，Viewer 本身同步返回；路由层负责监听渲染错误及最终 destroy。
 * 默认按需渲染且时钟静止，动画示例必须显式 requestRender 或临时开启连续帧并在退出时恢复。
 */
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
