export type ExampleEngine = "three" | "cesium";

/** 只解码首段。示例 ID 的转义有误时，导航仍可渲染。 */
export function getExampleEngine(pathname: string): ExampleEngine {
  const segment = pathname.split("/").filter(Boolean)[0] ?? "";
  try {
    return decodeURIComponent(segment) === "cesium" ? "cesium" : "three";
  } catch {
    return "three";
  }
}
