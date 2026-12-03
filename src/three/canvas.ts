/** 限制高像素密度屏幕的绘制分辨率。 */
export const DEFAULT_CANVAS_DPR: [number, number] = [1, 1.75];

export const DEFAULT_CANVAS_GL = {
  antialias: true,
  alpha: false,
  powerPreference: "high-performance" as const,
};
