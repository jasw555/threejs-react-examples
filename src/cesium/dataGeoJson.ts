/** GeoJSON 使用 [经度, 纬度]（度），顺序与许多地图 UI 的“纬度、经度”显示不同。 */
export type GeoCoordinate = [number, number];
export interface GeoJsonDraft { point: GeoCoordinate; line: GeoCoordinate[]; polygon: GeoCoordinate[] }
interface ExportFeature {
  type: "Feature";
  properties: { name: string; source: string };
  geometry: { type: "Point"; coordinates: GeoCoordinate } | { type: "LineString"; coordinates: GeoCoordinate[] } | { type: "Polygon"; coordinates: GeoCoordinate[][] };
}
export interface ExportCollection { type: "FeatureCollection"; features: ExportFeature[] }

/** 每次返回独立可编辑数据；重置时不会复用上一次操作修改过的数组。 */
export function createGeoJsonDraft(): GeoJsonDraft {
  return { point: [114.2, 30.65], line: [[113.8, 30.5], [114.0, 30.85], [114.45, 30.75]], polygon: [[114.0, 30.15], [114.5, 30.2], [114.3, 30.5]] };
}

/** 二维叉积为正表示左转，凸包只保留外边界的左转顶点。 */
function turn(a: GeoCoordinate, b: GeoCoordinate, c: GeoCoordinate): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/**
 * 单调链凸包：先排序去重，再分别构造上下链，复杂度 O(n log n)。
 * 返回不含重复首点的逆时针外边界，内部点与边上的共线点会被剔除。
 * 这是局部经纬度平面上的编辑示范，不用于跨 180° 经线或覆盖极点的地理区域。
 */
export function convexPolygon(points: readonly GeoCoordinate[]): GeoCoordinate[] {
  const sorted = [...points].sort((a: GeoCoordinate, b: GeoCoordinate): number => a[0] - b[0] || a[1] - b[1]);
  const unique = sorted.filter((point: GeoCoordinate, index: number): boolean => index === 0 || point[0] !== sorted[index - 1][0] || point[1] !== sorted[index - 1][1]);
  if (unique.length <= 2) return unique.map(([longitude, latitude]: GeoCoordinate): GeoCoordinate => [longitude, latitude]);
  const half = (sequence: readonly GeoCoordinate[]): GeoCoordinate[] => {
    const result: GeoCoordinate[] = [];
    for (const point of sequence) {
      while (result.length >= 2 && turn(result[result.length - 2], result[result.length - 1], point) <= 0) result.pop();
      result.push(point);
    }
    return result.slice(0, -1);
  };
  return [...half(unique), ...half([...unique].reverse())];
}

/**
 * 导出与草稿脱离引用的 GeoJSON 快照；面外环至少 4 个坐标并显式首尾闭合。
 * 显示场景为避免遮挡而抬高几何体，但编辑内容只有水平坐标，不把显示高度写成业务高程。
 */
export function exportGeoJsonDraft(draft: GeoJsonDraft): ExportCollection {
  const coordinates = [draft.point, ...draft.line, ...draft.polygon];
  if (coordinates.some(([longitude, latitude]: GeoCoordinate): boolean => !Number.isFinite(longitude) || !Number.isFinite(latitude)
    || longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90)) {
    throw new RangeError("GeoJSON 坐标必须为有效的 WGS84 经度（−180–180°）和纬度（−90–90°）");
  }
  const copy = ([longitude, latitude]: GeoCoordinate): GeoCoordinate => [longitude, latitude];
  const polygon = convexPolygon(draft.polygon);
  if (draft.line.length < 2 || polygon.length < 3) throw new Error("线至少需要 2 个顶点，面至少需要 3 个非共线顶点");
  return { type: "FeatureCollection", features: [
    { type: "Feature", properties: { name: "编辑点", source: "合成初始数据与用户交互编辑" }, geometry: { type: "Point", coordinates: copy(draft.point) } },
    { type: "Feature", properties: { name: "编辑线", source: "合成初始数据与用户交互编辑" }, geometry: { type: "LineString", coordinates: draft.line.map(copy) } },
    { type: "Feature", properties: { name: "编辑面", source: "合成初始数据与用户交互编辑" }, geometry: { type: "Polygon", coordinates: [[...polygon.map(copy), copy(polygon[0])]] } },
  ] };
}
