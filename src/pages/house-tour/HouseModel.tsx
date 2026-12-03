import { useLayoutEffect, useRef, type JSX } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { Color, InstancedMesh, Matrix4 } from "three";
import { HOUSE_ROOMS, HOUSE_WALLS, type HousePoint, type HouseWall } from "./houseData";
import { HouseFurniture } from "./HouseFurniture";

export interface HouseModelProps {
  mode: "overview" | "walk";
  onFloorClick: (point: HousePoint, delta: number) => void;
  onFloorHover?: (point: HousePoint | null) => void;
}

interface FloorBoard { x: number; z: number; width: number; tone: number }

/** 半板错缝保持外边界恰好为 10 × 8 m，所有木板合成一次实例绘制。 */
function createFloorBoards(): FloorBoard[] {
  const boards: FloorBoard[] = [];
  for (let row = 0; row < 32; row += 1) {
    const offset = row % 2 === 0 ? 0 : 0.625;
    for (let column = -1; column < 8; column += 1) {
      const left = Math.max(-5, -5 + column * 1.25 + offset);
      const right = Math.min(5, -5 + (column + 1) * 1.25 + offset);
      if (right <= left) continue;
      boards.push({ x: (left + right) / 2, z: -3.875 + row * 0.25, width: right - left, tone: ((row * 7 + column * 13) % 9) / 9 });
    }
  }
  return boards;
}

const FLOOR_BOARDS = createFloorBoards();

function OakFloor(): JSX.Element {
  const instance = useRef<InstancedMesh>(null);
  useLayoutEffect((): void => {
    const mesh = instance.current;
    if (!mesh) return;
    const matrix = new Matrix4();
    const color = new Color();
    FLOOR_BOARDS.forEach((board: FloorBoard, index: number): void => {
      matrix.makeScale(board.width - 0.006, 0.025, 0.246);
      matrix.setPosition(board.x, -0.0125, board.z);
      mesh.setMatrixAt(index, matrix);
      color.set("#cdb58e").multiplyScalar(0.93 + board.tone * 0.12);
      mesh.setColorAt(index, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // 包围体要在实例变换写入后计算，否则房间边缘射线和视锥裁剪可能沿用原点小盒体。
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, []);
  // 几何、材质归这个声明式实例所有，React Three Fiber 在卸载时统一释放 GPU 资源。
  return <instancedMesh ref={instance} args={[undefined, undefined, FLOOR_BOARDS.length]} receiveShadow>
    <boxGeometry args={[1, 1, 1]} />
    <meshStandardMaterial roughness={0.8} metalness={0} />
  </instancedMesh>;
}

/** 室内玻璃背板模拟柔和日光，无在线环境贴图，也不额外创建需要清理的纹理。 */
function WindowPanel({ x, z, rotation, width = 2 }: { x: number; z: number; rotation: number; width?: number }): JSX.Element {
  return <group position={[x, 1.68, z]} rotation={[0, rotation, 0]}>
    <mesh position={[0, 0, 0]}>
      <boxGeometry args={[width, 1.62, 0.035]} />
      <meshStandardMaterial color="#d5e6e5" emissive="#bacfca" emissiveIntensity={0.3} roughness={0.25} />
    </mesh>
    {[-1, 1].map((side: number): JSX.Element => <mesh key={`side-${side}`} position={[side * (width / 2 + 0.035), 0, 0.03]} castShadow>
      <boxGeometry args={[0.07, 1.78, 0.09]} /><meshStandardMaterial color="#e9e4d9" roughness={0.75} />
    </mesh>)}
    {[-1, 1].map((side: number): JSX.Element => <mesh key={`top-${side}`} position={[0, side * 0.855, 0.03]} castShadow>
      <boxGeometry args={[width + 0.14, 0.07, 0.09]} /><meshStandardMaterial color="#e9e4d9" roughness={0.75} />
    </mesh>)}
    <mesh position={[0, 0, 0.035]}><boxGeometry args={[0.045, 1.62, 0.055]} /><meshStandardMaterial color="#e4ded1" roughness={0.65} /></mesh>
    <mesh position={[0, -0.87, 0.14]} castShadow><boxGeometry args={[width + 0.22, 0.06, 0.28]} /><meshStandardMaterial color="#dad2c1" roughness={0.7} /></mesh>
    {[-1, 1].map((side: number): JSX.Element => <mesh key={`curtain-${side}`} position={[side * (width / 2 + 0.22), -0.03, 0.18]} castShadow>
      <boxGeometry args={[0.28, 1.85, 0.11]} /><meshStandardMaterial color="#d8d0bf" roughness={1} />
    </mesh>)}
  </group>;
}

function ApartmentWall({ wall, overview }: { wall: HouseWall; overview: boolean }): JSX.Element {
  const exterior = Math.abs(wall.x) > 4.9 || Math.abs(wall.z) > 3.9;
  const height = overview ? (exterior ? 0.45 : 0.32) : wall.height;
  return <group name={wall.id}>
    <mesh position={[wall.x, height / 2, wall.z]} castShadow receiveShadow>
      <boxGeometry args={[wall.width, height, wall.depth]} />
      <meshStandardMaterial color={exterior ? "#f2ede2" : "#f7f3e9"} roughness={0.88} />
    </mesh>
    <mesh position={[wall.x, 0.045, wall.z]} castShadow receiveShadow>
      <boxGeometry args={[wall.width + 0.025, 0.09, wall.depth + 0.025]} />
      <meshStandardMaterial color="#c8bcaa" roughness={0.85} />
    </mesh>
    {overview && <mesh position={[wall.x, height + 0.014, wall.z]} receiveShadow>
      <boxGeometry args={[wall.width + 0.014, 0.028, wall.depth + 0.014]} />
      <meshStandardMaterial color="#ddd5c5" roughness={0.85} />
    </mesh>}
  </group>;
}

function BathroomFloor(): JSX.Element {
  return <group>
    {Array.from({ length: 48 }, (_: unknown, index: number): JSX.Element => <mesh key={index} position={[-0.95 + (index % 6) * 0.38, 0.008, -3.76 + Math.floor(index / 6) * 0.36]} receiveShadow>
      <boxGeometry args={[0.374, 0.016, 0.354]} /><meshStandardMaterial color={index % 5 === 0 ? "#c6cfca" : "#dce0d8"} roughness={0.45} />
    </mesh>)}
  </group>;
}

/**
 * 墙、门洞与家具共同遵循 houseData 的米制平面坐标，碰撞计算和可见模型使用同一布局。
 * 这里只把可见地板的世界坐标交给控制器；点击距离、碰撞与寻路在父层统一裁决。
 * 墙和家具只拦截 click，保留 pointermove 冒泡供拖动视角，避免“手指碰到沙发就不能转头”。
 */
export function HouseModel({ mode, onFloorClick, onFloorHover }: HouseModelProps): JSX.Element {
  const overview = mode === "overview";
  const clickFloor = (event: ThreeEvent<MouseEvent>): void => {
    event.stopPropagation();
    onFloorClick([event.point.x, event.point.z], event.delta);
  };
  const hoverFloor = (event: ThreeEvent<PointerEvent>): void => { onFloorHover?.([event.point.x, event.point.z]); };
  const blockFloorClick = (event: ThreeEvent<MouseEvent>): void => { event.stopPropagation(); };
  const livingAccent = HOUSE_ROOMS.find((room): boolean => room.id === "living")?.color ?? "#91aaa0";
  const livingColor = new Color("#c5c2b2").lerp(new Color(livingAccent), 0.2);
  return <group name="现代公寓 · 10 × 8 m">
    <group onClick={clickFloor} onPointerMove={hoverFloor} onPointerLeave={(): void => { onFloorHover?.(null); }}>
      <mesh position={[0, -0.14, 0]} receiveShadow><boxGeometry args={[10.12, 0.23, 8.12]} /><meshStandardMaterial color="#b3a48e" roughness={0.85} /></mesh>
      <OakFloor />
      <BathroomFloor />
      <mesh position={[-2.7, 0.014, 1.7]} receiveShadow><boxGeometry args={[3.3, 0.024, 3.15]} /><meshStandardMaterial color="#c5c2b2" roughness={1} /></mesh>
      <mesh position={[-2.7, 0.027, 1.7]} receiveShadow><boxGeometry args={[3.03, 0.006, 2.88]} /><meshStandardMaterial color={livingColor} roughness={1} /></mesh>
      <mesh position={[0.1, 0.014, 0.9]} receiveShadow><boxGeometry args={[2.4, 0.025, 2.1]} /><meshStandardMaterial color="#d9cdbc" roughness={1} /></mesh>
    </group>
    <group onClick={blockFloorClick}>
      {HOUSE_WALLS.map((wall: HouseWall): JSX.Element => <ApartmentWall key={wall.id} wall={wall} overview={overview} />)}
      {!overview && <group>
        {[-3, 0, 3].map((x: number): JSX.Element => <group key={`door-${x}`} position={[x, 0, -1]}>
          <mesh position={[0, 2.5, 0]} castShadow receiveShadow><boxGeometry args={[1.2, 0.6, 0.12]} /><meshStandardMaterial color="#f7f3e9" roughness={0.88} /></mesh>
          <mesh position={[0, 2.18, 0]} castShadow><boxGeometry args={[1.36, 0.08, 0.17]} /><meshStandardMaterial color="#c0a88a" roughness={0.78} /></mesh>
          {[-1, 1].map((side: number): JSX.Element => <mesh key={side} position={[side * 0.64, 1.08, 0]} castShadow><boxGeometry args={[0.08, 2.16, 0.17]} /><meshStandardMaterial color="#c0a88a" roughness={0.78} /></mesh>)}
        </group>)}
        <WindowPanel x={-3} z={-3.915} rotation={0} width={1.95} />
        <WindowPanel x={3.5} z={-3.915} rotation={0} width={1.85} />
        <WindowPanel x={0} z={-3.915} rotation={0} width={0.76} />
        <WindowPanel x={-3} z={3.915} rotation={Math.PI} width={2.2} />
        <WindowPanel x={0.2} z={3.915} rotation={Math.PI} width={2} />
      </group>}
    </group>
    <HouseFurniture />
  </group>;
}
