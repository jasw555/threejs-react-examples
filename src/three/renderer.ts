import { SRGBColorSpace, type WebGLRenderer } from "three";

/**
 * WebGLRenderer 的公共初始化逻辑。
 *
 * 项目展示的是照片、地图贴图和标准颜色材质，统一使用 sRGB 输出可以让纹理颜色和
 * UI 设计稿保持一致。Canvas 仍然负责创建 renderer，本函数只配置已经创建好的实例。
 *
 * @param renderer React Three Fiber 在 Canvas onCreated 回调中提供的渲染器。
 */
export function configureRenderer(renderer: WebGLRenderer): void {
  renderer.outputColorSpace = SRGBColorSpace;
}
