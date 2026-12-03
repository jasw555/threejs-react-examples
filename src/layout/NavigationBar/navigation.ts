/** 导航只区分两个引擎；具体示例是否合法由路由页面负责判断。 */
export type ExampleEngine = "three" | "cesium";

/**
 * 从第一个路径段推导引擎，支持直接访问和浏览器前进 / 后退。
 *
 * 只解码引擎段，避免 `/cesium/%` 等非法示例 ID 让整个导航抛出 URIError。
 * 畸形的引擎段退回 Three.js 导航，实际页面仍由路由的 404 分支处理。
 * 不能用 startsWith("/cesium")，否则 `/cesium-other` 也会被错误归类。
 */
export function getExampleEngine(pathname: string): ExampleEngine {
  const segment = pathname.split("/").filter(Boolean)[0] ?? "";
  try {
    return decodeURIComponent(segment) === "cesium" ? "cesium" : "three";
  } catch {
    return "three";
  }
}
