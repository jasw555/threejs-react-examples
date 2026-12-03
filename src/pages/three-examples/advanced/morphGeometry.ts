import { Box3, BufferAttribute, Sphere, SphereGeometry, Vector3 } from "three";

/**
 * 两个目标共享球面的顶点顺序与三角形索引，GPU 才能逐顶点插值。
 * morphTargetsRelative=false 表示缓冲区存绝对目标位置，实际位移为 target-base。
 */
export function createMorphGeometry(): SphereGeometry {
  const geometry = new SphereGeometry(1.8, 48, 24);
  const position = geometry.getAttribute("position");
  const cube = new Float32Array(position.count * 3);
  const wave = new Float32Array(position.count * 3);
  const point = new Vector3();
  for (let index = 0; index < position.count; index += 1) {
    point.fromBufferAttribute(position, index);
    const divisor = Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z));
    // 沿原点射线投到立方体：将绝对值最大的分量固定为半边长 1.4。
    cube[index * 3] = point.x / divisor * 1.4;
    cube[index * 3 + 1] = point.y / divisor * 1.4;
    cube[index * 3 + 2] = point.z / divisor * 1.4;
    // 球极点没有唯一经度，直接使用 atan2 会让重合的极点被移到不同高度。
    // 用水平半径压低极区振幅，使同一位置的 UV 重复顶点仍落在同一点。
    const angularAmplitude = Math.hypot(point.x, point.z) / 1.8;
    const multiplier = 1 + 0.2 * angularAmplitude * Math.sin(point.y * 4 + Math.atan2(point.z, point.x) * 3);
    wave[index * 3] = point.x * multiplier;
    wave[index * 3 + 1] = point.y * multiplier;
    wave[index * 3 + 2] = point.z * multiplier;
  }
  const targets = [new BufferAttribute(cube, 3), new BufferAttribute(wave, 3)];
  geometry.morphAttributes.position = targets;
  geometry.morphAttributes.normal = targets.map((attribute: BufferAttribute): BufferAttribute => {
    // 为每个目标重新计算法线，避免只有位置改变、光照仍沿用原球面法线。
    const target = geometry.clone();
    target.morphAttributes = {};
    target.setAttribute("position", attribute);
    target.computeVertexNormals();
    const normal = new BufferAttribute(new Float32Array(target.getAttribute("normal").array), 3);
    target.dispose();
    return normal;
  });
  geometry.morphTargetsRelative = false;
  // 两个手动滑块可同时为 1；此时位置是 cube+wave-base，可能超出任一单目标。
  // 权重域是 [0,1]²，线性映射的极值在四个角点；包住四者即可覆盖整个滑块域。
  const bounds = new Box3();
  const combined = new Vector3();
  for (let index = 0; index < position.count; index += 1) {
    bounds.expandByPoint(point.fromBufferAttribute(position, index));
    bounds.expandByPoint(point.fromBufferAttribute(targets[0], index));
    bounds.expandByPoint(combined.fromBufferAttribute(targets[1], index));
    combined.add(point).sub(point.fromBufferAttribute(position, index));
    bounds.expandByPoint(combined);
  }
  geometry.boundingBox = bounds;
  geometry.boundingSphere = bounds.getBoundingSphere(new Sphere());
  return geometry;
}
