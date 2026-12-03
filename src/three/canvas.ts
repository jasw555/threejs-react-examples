/**
 * React Three Fiber Canvas 的公共配置。
 *
 * Canvas 会负责创建 Scene、Camera、WebGLRenderer 和默认渲染循环，页面只需要提供
 * 场景对象与页面专属的 camera/controls 参数。这里集中保存所有页面都相同的渲染器选项，
 * 避免 Demo 分别维护一份容易产生差异的配置。
 */

/**
 * 设备像素比范围，数组顺序是 [最小值, 最大值]。
 * 最大值限制为 1.75，可以避免高 DPI 设备把 WebGL 绘制缓冲区放大到过高而拖慢全景图和地图。
 */
export const DEFAULT_CANVAS_DPR: [number, number] = [1, 1.75];

/**
 * 默认 WebGLRenderer 参数。
 * antialias 开启边缘抗锯齿，alpha=false 表示 Canvas 使用不透明背景，
 * powerPreference 请求浏览器优先选择高性能 GPU。
 */
export const DEFAULT_CANVAS_GL = {
  antialias: true,
  alpha: false,
  powerPreference: "high-performance" as const,
};
