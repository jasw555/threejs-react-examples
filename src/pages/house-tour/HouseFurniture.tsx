import { useEffect, useMemo } from "react";
import { RoundedBox } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { MeshStandardMaterial } from "three";

type Vector3Tuple = [number, number, number];

export interface FurnitureMaterials {
  wood: MeshStandardMaterial;
  linen: MeshStandardMaterial;
  beige: MeshStandardMaterial;
  accent: MeshStandardMaterial;
  stone: MeshStandardMaterial;
  dark: MeshStandardMaterial;
  metal: MeshStandardMaterial;
  mirror: MeshStandardMaterial;
  green: MeshStandardMaterial;
}

export interface FurniturePartProps {
  size: Vector3Tuple;
  position: Vector3Tuple;
  material: MeshStandardMaterial;
  rotation?: Vector3Tuple;
  rounded?: boolean;
}

/** 每个网格拥有自己的声明式几何；圆角只用于软装与接触边缘，限制细分以控制面数。 */
function Part({ size, position, material, rotation, rounded = false }: FurniturePartProps): React.JSX.Element {
  return rounded
    ? <RoundedBox args={size} radius={Math.min(0.045, ...size.map((value: number): number => value / 3))} smoothness={2} bevelSegments={1} position={position} rotation={rotation} material={material} castShadow receiveShadow />
    : <mesh position={position} rotation={rotation} material={material} castShadow receiveShadow><boxGeometry args={size} /></mesh>;
}

export interface FurnitureCylinderProps {
  position: Vector3Tuple;
  radius: number;
  height: number;
  material: MeshStandardMaterial;
}

function Cylinder({ position, radius, height, material }: FurnitureCylinderProps): React.JSX.Element {
  return <mesh position={position} material={material} castShadow receiveShadow><cylinderGeometry args={[radius, radius, height, 12]} /></mesh>;
}

export interface FurnitureBedProps {
  position: Vector3Tuple;
  width: number;
  materials: FurnitureMaterials;
}

/** 床的深度固定 1.7 m；靠背、画框、枕头及覆盖物全部收进床架的 XZ 占地。 */
function Bed({ position, width, materials: m }: FurnitureBedProps): React.JSX.Element {
  return <group position={position}>
    <Part size={[width, 0.27, 1.7]} position={[0, 0.275, 0]} material={m.wood} rounded />
    {[-1, 1].flatMap((x: number) => [-1, 1].map((z: number) => <Cylinder key={`${x}-${z}`} position={[x * (width / 2 - 0.14), 0.08, z * 0.68]} radius={0.045} height={0.16} material={m.wood} />))}
    <Part size={[width - 0.04, 0.9, 0.1]} position={[0, 0.62, -0.79]} material={m.beige} rounded />
    <Part size={[width - 0.12, 0.25, 1.49]} position={[0, 0.52, 0.035]} material={m.linen} rounded />
    <Part size={[width - 0.1, 0.11, 1.18]} position={[0, 0.665, 0.17]} material={m.linen} rounded />
    {[-1, 1].map((side: number) => <Part key={side} size={[width * 0.36, 0.17, 0.38]} position={[side * width * 0.23, 0.745, -0.48]} rotation={[-0.12, 0, 0]} material={m.linen} rounded />)}
    <Part size={[width - 0.08, 0.035, 0.43]} position={[0, 0.738, 0.48]} material={m.accent} rounded />
    <Part size={[width * 0.54, 0.48, 0.034]} position={[0, 1.52, -0.81]} material={m.wood} />
    <Part size={[width * 0.54 - 0.045, 0.435, 0.012]} position={[0, 1.52, -0.786]} material={m.linen} />
    <Part size={[width * 0.25, 0.23, 0.006]} position={[-0.1, 1.52, -0.776]} material={m.accent} rounded />
  </group>;
}

export interface FurnitureGroupProps { materials: FurnitureMaterials }

/** 沙发沿 Z 轴展开，左右扶手和靠垫都不越过 1.5×2.5 m 碰撞矩形。 */
function Sofa({ materials: m }: FurnitureGroupProps): React.JSX.Element {
  return <group position={[-3.65, 0, 1.7]}>
    <Part size={[1.35, 0.13, 2.32]} position={[0, 0.135, 0]} material={m.wood} />
    <Part size={[1.5, 0.25, 2.5]} position={[0, 0.32, 0]} material={m.beige} rounded />
    <Part size={[0.18, 0.66, 2.45]} position={[-0.66, 0.68, 0]} material={m.beige} rounded />
    {[-1, 1].map((side: number) => <group key={side}>
      <Part size={[1.18, 0.19, 1.045]} position={[0.04, 0.54, side * 0.535]} material={m.linen} rounded />
      <Part size={[0.22, 0.44, 1.035]} position={[-0.47, 0.8, side * 0.54]} material={m.beige} rounded />
      <Part size={[1.4, 0.38, 0.2]} position={[0.03, 0.595, side * 1.15]} material={m.beige} rounded />
      <Part size={[0.2, 0.3, 0.37]} position={[-0.25, 0.77, side * 0.82]} rotation={[side * 0.13, 0, -0.12]} material={m.accent} rounded />
    </group>)}
  </group>;
}

function CoffeeTable({ materials: m }: FurnitureGroupProps): React.JSX.Element {
  return <group position={[-2, 0, 1.7]}>
    <Part size={[0.7, 0.065, 1]} position={[0, 0.44, 0]} material={m.wood} rounded />
    {[-1, 1].flatMap((x: number) => [-1, 1].map((z: number) => <Cylinder key={`${x}-${z}`} position={[x * 0.24, 0.215, z * 0.37]} radius={0.035} height={0.43} material={m.wood} />))}
    <Part size={[0.27, 0.042, 0.34]} position={[-0.09, 0.494, -0.16]} material={m.accent} />
    <Part size={[0.25, 0.024, 0.32]} position={[-0.09, 0.527, -0.16]} material={m.linen} />
    <Cylinder position={[0.15, 0.482, 0.25]} radius={0.087} height={0.018} material={m.stone} />
    <Cylinder position={[0.15, 0.536, 0.25]} radius={0.05} height={0.09} material={m.stone} />
    <Cylinder position={[0.15, 0.582, 0.25]} radius={0.037} height={0.003} material={m.dark} />
  </group>;
}

/** 四椅位于桌子两侧；整组碰撞占地为 1.5×1.7 m，椅背最外侧保留少量余量。 */
function DiningTable({ materials: m }: FurnitureGroupProps): React.JSX.Element {
  return <group position={[0.1, 0, 0.9]}>
    <Part size={[1.5, 0.075, 1]} position={[0, 0.78, 0]} material={m.wood} rounded />
    {[-1, 1].map((side: number) => <Part key={side} size={[0.1, 0.7, 0.55]} position={[side * 0.4, 0.37, 0]} material={m.wood} rounded />)}
    {[-1, 1].flatMap((x: number) => [-1, 1].map((z: number) => <group key={`${x}-${z}`} position={[x * 0.49, 0, z * 0.65]}>
      <Part size={[0.38, 0.065, 0.34]} position={[0, 0.445, 0]} material={m.beige} rounded />
      <Part size={[0.36, 0.4, 0.045]} position={[0, 0.75, z * 0.165]} material={m.wood} rounded />
      {[-1, 1].map((leg: number) => <Part key={leg} size={[0.035, 0.42, 0.28]} position={[leg * 0.13, 0.21, 0]} material={m.wood} />)}
    </group>))}
    <Cylinder position={[0, 0.824, 0]} radius={0.077} height={0.012} material={m.stone} />
    <mesh position={[0, 0.888, 0]} material={m.stone} castShadow><cylinderGeometry args={[0.07, 0.052, 0.11, 12]} /></mesh>
    <Cylinder position={[0, 0.946, 0]} radius={0.061} height={0.006} material={m.dark} />
    <Cylinder position={[0, 1.04, 0]} radius={0.008} height={0.19} material={m.green} />
    <mesh position={[0.045, 1.025, 0]} rotation={[0, 0, -0.5]} scale={[0.075, 0.018, 0.032]} material={m.green} castShadow><sphereGeometry args={[1, 10, 6]} /></mesh>
    <mesh position={[-0.04, 1.075, 0.02]} rotation={[0.3, 0.4, 0.6]} scale={[0.07, 0.016, 0.03]} material={m.green} castShadow><sphereGeometry args={[1, 10, 6]} /></mesh>
    <mesh position={[0.02, 1.135, -0.015]} rotation={[0, 0.2, -0.85]} scale={[0.066, 0.018, 0.028]} material={m.green} castShadow><sphereGeometry args={[1, 10, 6]} /></mesh>
  </group>;
}

/** 龙头用低段数圆管和半圆弯管组成，所有几何仍由 R3F 按各自网格生命周期回收。 */
function Faucet({ materials: m }: FurnitureGroupProps): React.JSX.Element {
  return <group>
    <Cylinder position={[0, 0.09, -0.06]} radius={0.013} height={0.18} material={m.metal} />
    <mesh position={[0, 0.18, 0]} rotation={[0, Math.PI / 2, 0]} material={m.metal} castShadow><torusGeometry args={[0.06, 0.012, 6, 12, Math.PI]} /></mesh>
    <Cylinder position={[0, 0.16, 0.06]} radius={0.013} height={0.04} material={m.metal} />
  </group>;
}

function Kitchen({ materials: m }: FurnitureGroupProps): React.JSX.Element {
  return <group position={[4.5, 0, 1]}>
    <Part size={[0.66, 0.83, 2.56]} position={[0.02, 0.445, -0.41]} material={m.wood} />
    <Part size={[0.7, 0.05, 2.6]} position={[0, 0.885, -0.4]} material={m.stone} />
    {[-1.25, -0.4, 0.45].map((z: number) => <group key={z}>
      <Part size={[0.014, 0.7, 0.815]} position={[-0.32, 0.47, z]} material={m.beige} />
      <Part size={[0.014, 0.018, 0.27]} position={[-0.34, 0.73, z]} material={m.metal} />
    </group>)}
    <Part size={[0.51, 0.035, 0.59]} position={[0, 0.926, -0.95]} material={m.metal} rounded />
    <Part size={[0.41, 0.008, 0.47]} position={[0, 0.938, -0.95]} material={m.dark} rounded />
    <group position={[0.25, 0.911, -0.99]}><Faucet materials={m} /></group>
    <Part size={[0.54, 0.023, 0.61]} position={[0, 0.923, 0.25]} material={m.dark} rounded />
    {[-1, 1].flatMap((x: number) => [-1, 1].map((z: number) => <mesh key={`${x}-${z}`} position={[x * 0.14, 0.94, 0.25 + z * 0.16]} rotation={[Math.PI / 2, 0, 0]} material={m.metal}><torusGeometry args={[0.077, 0.006, 6, 12]} /></mesh>))}
    <Part size={[0.64, 1.74, 0.76]} position={[0.02, 0.88, 1.3]} material={m.stone} rounded />
    <Part size={[0.018, 1.65, 0.71]} position={[-0.309, 0.91, 1.3]} material={m.linen} rounded />
    <Part size={[0.01, 0.015, 0.71]} position={[-0.323, 1.26, 1.3]} material={m.metal} />
    <Part size={[0.022, 0.34, 0.022]} position={[-0.336, 0.99, 1.54]} material={m.metal} rounded />
  </group>;
}

function Bathroom({ materials: m }: FurnitureGroupProps): React.JSX.Element {
  return <group position={[-0.65, 0, -3.5]}>
    <Part size={[0.76, 0.66, 0.46]} position={[0, 0.39, 0]} material={m.wood} rounded />
    <Part size={[0.8, 0.045, 0.5]} position={[0, 0.742, 0]} material={m.stone} />
    <Part size={[0.6, 0.1, 0.35]} position={[0, 0.813, 0.035]} material={m.linen} rounded />
    <Part size={[0.46, 0.012, 0.23]} position={[0, 0.852, 0.035]} material={m.mirror} rounded />
    <group position={[0.26, 0.768, -0.08]}><Faucet materials={m} /></group>
    <Part size={[0.68, 0.76, 0.034]} position={[0, 1.41, -0.227]} material={m.wood} rounded />
    <Part size={[0.62, 0.7, 0.012]} position={[0, 1.41, -0.202]} material={m.mirror} rounded />
  </group>;
}

/** 公寓家具按既定碰撞占地布置；只截断点击冒泡，保留 pointermove 给漫游交互。 */
export function HouseFurniture(): React.JSX.Element {
  const materials = useMemo((): FurnitureMaterials => ({
    wood: new MeshStandardMaterial({ color: "#b89168", roughness: 0.76 }),
    linen: new MeshStandardMaterial({ color: "#f3eee4", roughness: 0.94 }),
    beige: new MeshStandardMaterial({ color: "#d2bf9f", roughness: 0.92 }),
    accent: new MeshStandardMaterial({ color: "#7d9488", roughness: 0.94 }),
    stone: new MeshStandardMaterial({ color: "#e4e1d8", roughness: 0.42 }),
    dark: new MeshStandardMaterial({ color: "#252d30", roughness: 0.3, metalness: 0.2 }),
    metal: new MeshStandardMaterial({ color: "#909c99", roughness: 0.28, metalness: 0.8 }),
    mirror: new MeshStandardMaterial({ color: "#a9c4c6", roughness: 0.12, metalness: 0.88 }),
    green: new MeshStandardMaterial({ color: "#647657", roughness: 0.85 }),
  }), []);
  // 几何由声明式 JSX 自动回收；通过 material 属性共享的材质不在 R3F 子节点树中，由唯一创建者清理一次。
  useEffect((): (() => void) => (): void => { Object.values(materials).forEach((material: MeshStandardMaterial): void => material.dispose()); }, [materials]);
  return <group onClick={(event: ThreeEvent<MouseEvent>): void => event.stopPropagation()}>
    <Bed position={[-3, 0, -2.9]} width={2} materials={materials} />
    <Bed position={[3.5, 0, -2.9]} width={1.8} materials={materials} />
    <Sofa materials={materials} />
    <CoffeeTable materials={materials} />
    <DiningTable materials={materials} />
    <Kitchen materials={materials} />
    <Bathroom materials={materials} />
  </group>;
}
