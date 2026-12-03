import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const outputDirectory = fileURLToPath(new URL('../public/cesium-demo/', import.meta.url));
const palette = [
  { name: '混凝土基座', color: [0.16, 0.21, 0.28, 1] },
  { name: '蓝色玻璃', color: [0.12, 0.48, 0.7, 1] },
  { name: '青色玻璃', color: [0.18, 0.68, 0.68, 1] },
  { name: '建筑边框', color: [0.76, 0.84, 0.88, 1] },
  { name: '暖色窗带', color: [1, 0.66, 0.25, 1] },
];
const groups = palette.map(() => ({ positions: [], normals: [], indices: [] }));

/** @param {number[]} center @param {number[]} size @param {number} material @returns {void} */
function addBox(center, size, material) {
  const group = groups[material];
  const faces = [
    [[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
    [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]],
    [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]],
    [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]],
    [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
    [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
  ];
  for (const [normal, corners] of faces) {
    const start = group.positions.length / 3;
    for (const corner of corners) {
      group.positions.push(...corner.map((value, axis) => center[axis] + value * size[axis] / 2));
      group.normals.push(...normal);
    }
    group.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
}

// 原创建筑使用米为单位，Y 轴朝上；每个面独立顶点以保留硬边法线。
addBox([0, 1.5, 0], [120, 3, 80], 0);
for (const [x, z, width, depth, height, material] of [
  [-29, -10, 30, 28, 98, 1], [12, -16, 34, 27, 70, 2], [28, 21, 38, 23, 42, 1],
]) {
  addBox([x, height / 2 + 3, z], [width, height, depth], material);
  addBox([x, height + 4.5, z], [width + 2, 3, depth + 2], 3);
  for (let y = 10; y < height; y += 9) {
    addBox([x, y, z], [width + 0.6, 1, depth + 0.6], y % 3 === 1 ? 4 : 3);
  }
  for (const edge of [-1, 1]) {
    addBox([x + edge * (width / 2 - 1), height / 2 + 3, z], [1.5, height, depth + 0.8], 3);
  }
}
addBox([-29, 109, -10], [1.5, 14, 1.5], 3);
addBox([0, 5, 24], [18, 4, 14], 4);

const chunks = [];
const bufferViews = [];
const accessors = [];
let byteLength = 0;

/** @param {Float32Array | Uint16Array} data @param {number} target @param {string} type @returns {number} */
function addAccessor(data, target, type) {
  const padding = (4 - byteLength % 4) % 4;
  chunks.push(Buffer.alloc(padding));
  byteLength += padding;
  const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const viewIndex = bufferViews.length;
  bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: buffer.length, target });
  chunks.push(buffer);
  byteLength += buffer.length;
  const components = type === 'VEC3' ? 3 : 1;
  const accessor = { bufferView: viewIndex, componentType: data instanceof Float32Array ? 5126 : 5123, count: data.length / components, type };
  if (target === 34962 && type === 'VEC3') {
    accessor.min = Array.from({ length: 3 }, (_, axis) => Math.min(...data.filter((_, index) => index % 3 === axis)));
    accessor.max = Array.from({ length: 3 }, (_, axis) => Math.max(...data.filter((_, index) => index % 3 === axis)));
  }
  accessors.push(accessor);
  return accessors.length - 1;
}

const primitives = groups.map((group, material) => ({
  attributes: {
    POSITION: addAccessor(new Float32Array(group.positions), 34962, 'VEC3'),
    NORMAL: addAccessor(new Float32Array(group.normals), 34962, 'VEC3'),
  },
  indices: addAccessor(new Uint16Array(group.indices), 34963, 'SCALAR'),
  material,
}));
const gltf = {
  asset: { version: '2.0', generator: 'WebGL 示例原创程序建筑', copyright: '本项目原创示例几何，可随项目使用' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: '示例建筑组' }],
  meshes: [{ primitives }],
  materials: palette.map(({ name, color }) => ({ name, pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0.12, roughnessFactor: 0.55 } })),
  buffers: [{ byteLength }], bufferViews, accessors,
};
const jsonBytes = Buffer.from(JSON.stringify(gltf));
const jsonChunk = Buffer.concat([jsonBytes, Buffer.alloc((4 - jsonBytes.length % 4) % 4, 0x20)]);
const binBytes = Buffer.concat(chunks);
const binChunk = Buffer.concat([binBytes, Buffer.alloc((4 - binBytes.length % 4) % 4)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);

/** @param {number} length @param {number} type @returns {Buffer} */
function chunkHeader(length, type) {
  const result = Buffer.alloc(8);
  result.writeUInt32LE(length, 0);
  result.writeUInt32LE(type, 4);
  return result;
}

// 3D Tiles 的局部坐标系为东、北、上；Cesium 会将 glTF 的 Y-up 自动转换为 Z-up。
const longitude = 116.391 * Math.PI / 180;
const latitude = 39.906 * Math.PI / 180;
const sinLon = Math.sin(longitude);
const cosLon = Math.cos(longitude);
const sinLat = Math.sin(latitude);
const cosLat = Math.cos(latitude);
const eccentricitySquared = 6.69437999014e-3;
const radius = 6378137 / Math.sqrt(1 - eccentricitySquared * sinLat * sinLat);
const transform = [
  -sinLon, cosLon, 0, 0,
  -sinLat * cosLon, -sinLat * sinLon, cosLat, 0,
  cosLat * cosLon, cosLat * sinLon, sinLat, 0,
  radius * cosLat * cosLon, radius * cosLat * sinLon, radius * (1 - eccentricitySquared) * sinLat, 1,
];
const tileset = {
  asset: { version: '1.1' },
  // 顶层误差表示整组建筑被省略时的误差；为 0 会使 Cesium 永远跳过根瓦片。
  geometricError: 256,
  root: {
    boundingVolume: { box: [0, 0, 58, 61, 0, 0, 0, 41, 0, 0, 0, 59] },
    geometricError: 0,
    refine: 'ADD', transform, content: { uri: 'buildings.glb' },
  },
};
await mkdir(outputDirectory, { recursive: true });
await writeFile(new URL('../public/cesium-demo/buildings.glb', import.meta.url), Buffer.concat([
  header, chunkHeader(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHeader(binChunk.length, 0x004e4942), binChunk,
]));
await writeFile(new URL('../public/cesium-demo/tileset.json', import.meta.url), `${JSON.stringify(tileset, null, 2)}\n`, 'utf8');
console.log(`已生成原创 glTF 建筑与 3D Tiles：${outputDirectory}`);
