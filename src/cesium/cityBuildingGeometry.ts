import { BoxGeometry, Cartesian3, MaterialAppearance, type Geometry } from "cesium";

/**
 * 创建以局部原点为中心的建筑盒体；width、depth、height 分别沿 X、Y、Z 轴，单位均为 m。
 * 几何本身不含经纬度与离地偏移，调用方应通过模型矩阵定位，并将中心抬高 height / 2。
 * 将墙面 UV 从 0～1 改为“实际边长 / 6”，使不同楼体都保持每 6 m 重复的窗格。
 * 顶底面用 t=-1 标记为无窗格表面；材质必须保留此分支，避免屋顶也出现竖向窗格。
 * 返回未压缩 UV，调用方的 Primitive 必须使用 compressVertices:false，防止重复坐标和负标记被压缩破坏。
 */
export function createCityBuildingGeometry(width: number, depth: number, height: number): Geometry {
  if (![width, depth, height].every((value: number): boolean => Number.isFinite(value) && value > 0)) {
    throw new RangeError("建筑宽度、深度和高度必须为有限正数。");
  }
  const geometry = BoxGeometry.createGeometry(BoxGeometry.fromDimensions({
    dimensions: new Cartesian3(width, depth, height),
    vertexFormat: MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat,
  }));
  const coordinates: unknown = geometry?.attributes.st?.values;
  if (!geometry || !(coordinates instanceof Float32Array) || coordinates.length !== 48) {
    throw new Error("建筑盒体未生成预期的 24 顶点纹理坐标。");
  }
  for (let index = 0; index < coordinates.length; index += 2) {
    const vertex = index / 2;
    // BoxGeometry 顺序为 +Z、-Z、+X、-X、+Y、-Y，每个面各 4 个顶点。
    const horizontalSize = vertex >= 8 && vertex < 16 ? depth : width;
    coordinates[index] *= horizontalSize / 6;
    coordinates[index + 1] = vertex < 8 ? -1 : coordinates[index + 1] * height / 6;
  }
  return geometry;
}
