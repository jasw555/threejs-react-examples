/** 经度、纬度，单位为度。 */
export type TCoordinate = [number, number];

/** 解析后的环省略重复的闭合顶点。 */
export type TLinearRing = TCoordinate[];

/** 第一个环是外轮廓，后续环是孔洞。 */
export type TPolygonCoordinates = TLinearRing[];

export type TMultiPolygonCoordinates = TPolygonCoordinates[];

export type TGeoGeometry =
  | { type: "Polygon"; coordinates: TPolygonCoordinates }
  | { type: "MultiPolygon"; coordinates: TMultiPolygonCoordinates };

export interface IGeoProperties {
  /** 源数据的 adcode 可能是字符串或数字。 */
  adcode?: number | string;
  name?: string;
}

export interface IGeoFeature {
  type: "Feature";
  properties: IGeoProperties;
  geometry: TGeoGeometry;
}

export interface IGeoFeatureCollection {
  type: "FeatureCollection";
  features: IGeoFeature[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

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

function parseLinearRing(value: unknown): TLinearRing | null {
  if (!Array.isArray(value)) return null;

  const coordinates: TLinearRing = [];
  for (const item of value) {
    const coordinate = parseCoordinate(item);
    // 丢弃单个坏点会改写省界，遇到无效坐标应拒绝整个环。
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
  // 先平移到首点再求有向面积，保留小岛轮廓的数值精度。
  const [originX, originY] = coordinates[0];
  let area = 0;
  for (let index = 1; index < coordinates.length - 1; index += 1) {
    const [x1, y1] = coordinates[index];
    const [x2, y2] = coordinates[index + 1];
    area += (x1 - originX) * (y2 - originY) - (x2 - originX) * (y1 - originY);
  }
  return area !== 0 ? coordinates : null;
}

function parsePolygonCoordinates(value: unknown): TPolygonCoordinates {
  if (!Array.isArray(value)) return [];

  const rings: TPolygonCoordinates = [];
  for (const item of value) {
    const ring = parseLinearRing(item);
    // 外环无效时丢弃整个多边形，后续孔洞不能充当外环。
    if (!ring) return [];
    rings.push(ring);
  }
  return rings;
}

function parseMultiPolygonCoordinates(
  value: unknown,
): TMultiPolygonCoordinates {
  if (!Array.isArray(value)) return [];

  return value
    .map(parsePolygonCoordinates)
    .filter((polygon) => polygon.length > 0);
}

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
