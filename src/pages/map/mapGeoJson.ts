/** 地图 GeoJSON 的独立解析边界；只处理数据，不创建 Three.js 或浏览器对象。 */
/** 经纬度坐标，数组顺序固定为 [经度 longitude, 纬度 latitude]，单位是度。 */
export type TCoordinate = [number, number];

/** GeoJSON 的一个线性环；首尾重复点会在解析阶段移除。 */
export type TLinearRing = TCoordinate[];

/** 一个 Polygon 的环集合：第一个环是外轮廓，后续环是孔洞。 */
export type TPolygonCoordinates = TLinearRing[];

/** MultiPolygon 的坐标集合，一个元素对应一个独立的 Polygon。 */
export type TMultiPolygonCoordinates = TPolygonCoordinates[];

/** 只接收本示例实际支持的 GeoJSON 几何类型，避免渲染阶段处理未知结构。 */
export type TGeoGeometry =
  | { type: "Polygon"; coordinates: TPolygonCoordinates }
  | { type: "MultiPolygon"; coordinates: TMultiPolygonCoordinates };

export interface IGeoProperties {
  /** GeoJSON 行政区编码；可能是数字，也可能是数据源保留的字符串编码。 */
  adcode?: number | string;
  /** 省份展示名称；缺失时由地图页面回退为“南海诸岛”。 */
  name?: string;
}

export interface IGeoFeature {
  /** GeoJSON 要素类型，解析后固定为 Feature。 */
  type: "Feature";
  /** 行政区属性，包含名称和可选编码。 */
  properties: IGeoProperties;
  /** 省份的 Polygon 或 MultiPolygon 边界。 */
  geometry: TGeoGeometry;
}

export interface IGeoFeatureCollection {
  /** GeoJSON 集合类型，解析后固定为 FeatureCollection。 */
  type: "FeatureCollection";
  /** 所有可渲染的省份要素。 */
  features: IGeoFeature[];
}

/**
 * 未知 JSON 的基础对象守卫，避免把 response.json() 直接当成 any 使用。
 * @param value 需要判断的未知运行时值。
 * @returns value 是非 null 的普通对象时返回 true。
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * 将一个未知值解析为合法的经纬度二元组。
 * @param value GeoJSON 坐标数组，预期前两个元素分别是经度和纬度。
 * @returns 合法的 [经度, 纬度]，数据不符合要求时返回 null。
 */
function parseCoordinate(value: unknown): TCoordinate | null {
  if (!Array.isArray(value) || value.length < 2) return null;

  const [longitude, latitude] = value;
  if (typeof longitude !== "number" || typeof latitude !== "number"
    || !Number.isFinite(longitude) || !Number.isFinite(latitude)
    || longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
    return null;
  }

  return [longitude, latitude];
}

/**
 * 解析一个 GeoJSON 线性环，并去掉闭合环重复的末尾点。
 * @param value 由多个坐标数组组成的未知环数据。
 * @returns 至少三个不同顶点且面积非零的线性环，否则返回 null。
 */
function parseLinearRing(value: unknown): TLinearRing | null {
  if (!Array.isArray(value)) return null;

  const coordinates: TLinearRing = [];
  for (const item of value) {
    const coordinate = parseCoordinate(item);
    // 删除坏点再连接相邻点会悄悄改变省界；环中任意坐标不合法就拒绝整个环。
    if (!coordinate) return null;
    coordinates.push(coordinate);
  }

  if (coordinates.length > 1) {
    const first = coordinates[0];
    const last = coordinates[coordinates.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) {
      coordinates.pop();
    }
  }

  if (coordinates.length < 3 || new Set(coordinates.map(([x, y]: TCoordinate): string => `${x},${y}`)).size < 3) return null;
  // 以首点为局部原点求有向面积，减少高经纬度下小岛坐标相乘再相减的精度损失。
  const [originX, originY] = coordinates[0];
  let area = 0;
  for (let index = 1; index < coordinates.length - 1; index += 1) {
    const [x1, y1] = coordinates[index];
    const [x2, y2] = coordinates[index + 1];
    area += (x1 - originX) * (y2 - originY) - (x2 - originX) * (y1 - originY);
  }
  return area !== 0 ? coordinates : null;
}

/**
 * 解析 Polygon 的多层环结构，第一层是外轮廓，后续层是孔洞。
 * @param value Polygon.coordinates 的未知值。
 * @returns 保持外环/孔洞关系的 Polygon；任意环无效时返回空集合。
 */
function parsePolygonCoordinates(value: unknown): TPolygonCoordinates {
  if (!Array.isArray(value)) return [];

  const rings: TPolygonCoordinates = [];
  for (const item of value) {
    const ring = parseLinearRing(item);
    // 第 0 环永远是外轮廓，不能通过 filter 把后续孔洞提升为实体；坏孔洞也不能静默填平。
    if (!ring) return [];
    rings.push(ring);
  }
  return rings;
}

/**
 * 解析 MultiPolygon 的结构，每一项仍然保持“外轮廓 + 孔洞”的关系。
 * @param value MultiPolygon.coordinates 的未知值。
 * @returns 至少包含一个有效 Polygon 的 MultiPolygon 坐标集合。
 */
function parseMultiPolygonCoordinates(
  value: unknown,
): TMultiPolygonCoordinates {
  if (!Array.isArray(value)) return [];

  return value
    .map(parsePolygonCoordinates)
    .filter((polygon) => polygon.length > 0);
}

/**
 * 对 fetch 返回的未知 JSON 做最小必要校验。
 * 数据有问题时返回 null，页面会显示错误状态，而不是让渲染阶段抛出难定位的异常。
 * @param value response.json() 返回的未知数据。
 * @returns 通过结构校验的 FeatureCollection，或 null。
 */
export function parseGeoJson(value: unknown): IGeoFeatureCollection | null {
  if (!isRecord(value) || value.type !== "FeatureCollection") return null;
  if (!Array.isArray(value.features)) return null;

  const features = value.features
    .map((item): IGeoFeature | null => {
      if (!isRecord(item) || item.type !== "Feature") return null;
      if (!isRecord(item.geometry)) return null;

      const properties: IGeoProperties = {};
      if (isRecord(item.properties)) {
        if (
          typeof item.properties.name === "string" &&
          item.properties.name.trim().length > 0
        ) {
          properties.name = item.properties.name;
        }

        if (
          typeof item.properties.adcode === "number" ||
          typeof item.properties.adcode === "string"
        ) {
          properties.adcode = item.properties.adcode;
        }
      }

      if (item.geometry.type === "Polygon") {
        const coordinates = parsePolygonCoordinates(item.geometry.coordinates);
        if (coordinates.length === 0) return null;
        return {
          type: "Feature",
          properties,
          geometry: {
            type: "Polygon",
            coordinates,
          },
        };
      }

      if (item.geometry.type === "MultiPolygon") {
        const coordinates = parseMultiPolygonCoordinates(item.geometry.coordinates);
        if (coordinates.length === 0) return null;
        return {
          type: "Feature",
          properties,
          geometry: {
            type: "MultiPolygon",
            coordinates,
          },
        };
      }

      return null;
    })
    .filter((feature): feature is IGeoFeature => feature !== null);

  return features.length > 0
    ? { type: "FeatureCollection", features }
    : null;
}
