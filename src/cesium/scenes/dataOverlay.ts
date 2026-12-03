import { Cartesian3, Color, ImageryLayer, Rectangle, SingleTileImageryProvider } from "cesium";
import type { Entity, Viewer } from "cesium";
import type { ExampleSession } from "../types";

/** 在浏览器本地绘制合成栅格，图像四边与地理矩形一一对应。 */
function createOverlayImage(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("浏览器无法创建合成影像 Canvas");
  const gradient = context.createRadialGradient(290, 220, 8, 260, 260, 320);
  gradient.addColorStop(0, "#f16b62");
  gradient.addColorStop(0.4, "#f9d579");
  gradient.addColorStop(0.72, "#4bd3b1");
  gradient.addColorStop(1, "#205382");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 512, 512);
  context.strokeStyle = "rgba(255,255,255,0.55)";
  context.lineWidth = 2;
  for (let position = 0; position <= 512; position += 64) {
    context.beginPath();
    context.moveTo(position, 0); context.lineTo(position, 512);
    context.moveTo(0, position); context.lineTo(512, position);
    context.stroke();
  }
  context.fillStyle = "#ffffff";
  context.font = "bold 26px sans-serif";
  context.fillText("本地合成调查影像", 20, 38);
  context.font = "20px sans-serif";
  context.fillText("北 ↑", 438, 38);
  context.fillText("演示数据 · 非遥感观测", 20, 486);
  return canvas.toDataURL("image/png");
}

/**
 * 演示单张影像的矩形地理配准：图像上边对应北侧，四角标注便于核对经纬度范围。
 * SingleTileImageryProvider 只适合矩形覆盖；旋转影像或投影纠正应先进行栅格重投影。
 */
export async function setupImageOverlay(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  const rectangle = Rectangle.fromDegrees(113.8, 30.2, 114.5, 30.9);
  const provider = await SingleTileImageryProvider.fromUrl(createOverlayImage(), { rectangle, credit: "本地合成栅格示例" });
  if (viewer.isDestroyed()) return {};
  const layer = new ImageryLayer(provider, { alpha: 0.75 });
  viewer.imageryLayers.add(layer);
  const corners = [[113.8, 30.2, "西南"], [114.5, 30.2, "东南"], [114.5, 30.9, "东北"], [113.8, 30.9, "西北"]] satisfies [number, number, string][];
  const markers: Entity[] = corners.map(([longitude, latitude, name]: [number, number, string]): Entity => viewer.entities.add({
    position: Cartesian3.fromDegrees(longitude, latitude, 300),
    point: { pixelSize: 8, color: Color.WHITE, outlineColor: Color.BLACK, outlineWidth: 2 },
    label: { text: `${name} ${longitude}°, ${latitude}°`, font: "13px sans-serif", showBackground: true, disableDepthTestDistance: Infinity },
  }));
  let disposed = false;
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const focus = (): void => { if (active()) viewer.camera.setView({ destination: Rectangle.fromDegrees(113.45, 29.95, 114.85, 31.15) }); };
  focus();
  report("本地 Canvas 影像已通过 SingleTileImageryProvider 配准到 113.8°–114.5°E、30.2°–30.9°N；颜色为合成演示数据。");
  return {
    actions: [
      { label: "显示 / 隐藏配准影像", run: (): void => { if (active()) { layer.show = !layer.show; viewer.scene.requestRender(); } } },
      { label: "显示 / 隐藏角点", run: (): void => { if (active()) { for (const marker of markers) marker.show = !marker.show; viewer.scene.requestRender(); } } },
      { label: "定位配准区域", run: focus },
    ],
    sliders: [
      { id: "overlay-alpha", label: "影像透明度", min: 0, max: 1, step: 0.05, value: 0.75, onChange: (value: number): void => { if (active()) { layer.alpha = value; viewer.scene.requestRender(); } } },
      { id: "overlay-brightness", label: "影像亮度", min: 0.3, max: 1.8, step: 0.05, value: 1, onChange: (value: number): void => { if (active()) { layer.brightness = value; viewer.scene.requestRender(); } } },
    ],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      if (viewer.isDestroyed()) return;
      // 图层和标注由不同集合拥有，两部分都需要移除；true 同时释放图层纹理。
      viewer.imageryLayers.remove(layer, true);
      for (const marker of markers) viewer.entities.remove(marker);
    },
  };
}
