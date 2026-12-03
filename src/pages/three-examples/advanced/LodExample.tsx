import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Detailed } from "@react-three/drei";
import type { LOD } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";

interface LodSceneProps { distance: number; wireframe: boolean; onLevel: (level: number) => void }

function LodScene({ distance, wireframe, onLevel }: LodSceneProps): React.JSX.Element {
  const lod = useRef<LOD>(null);
  const previous = useRef(-1);
  const camera = useThree((state) => state.camera);
  useEffect((): void => { camera.position.normalize().multiplyScalar(distance); camera.lookAt(0, 0, 0); }, [camera, distance]);
  useFrame((): void => {
    // Detailed 在帧循环中根据距离选择等级，只在等级改变时更新 React 文案，避免每帧重渲染。
    const level = lod.current?.getCurrentLevel() ?? 0;
    if (level !== previous.current) { previous.current = level; onLevel(level); }
  });
  return <>
    {/* 阈值附近保留 5% 滞回区，防止相机在分界处轻微抖动时反复切换两套网格。 */}
    <Detailed ref={lod} distances={[0, 9, 17]} hysteresis={0.05}>
      <mesh><sphereGeometry args={[1.8, 64, 32]} /><meshStandardMaterial color="#65e0d4" wireframe={wireframe} roughness={0.5} /></mesh>
      <mesh><sphereGeometry args={[1.8, 16, 8]} /><meshStandardMaterial color="#72a8f5" wireframe={wireframe} roughness={0.5} /></mesh>
      <mesh><sphereGeometry args={[1.8, 8, 4]} /><meshStandardMaterial color="#ffba72" wireframe={wireframe} roughness={0.5} /></mesh>
    </Detailed>
    <gridHelper args={[16, 16, "#31566c", "#1b374b"]} position={[0, -2, 0]} />
  </>;
}

export function LodExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [distance, setDistance] = useState(7);
  const [wireframe, setWireframe] = useState(true);
  const [level, setLevel] = useState(0);
  const names = ["高精度 64 × 32 分段", "中精度 16 × 8 分段", "低精度 8 × 4 分段"];
  return <ExampleLayout id="lod" onReset={onReset} status={`当前：${names[level]}。真实 THREE.LOD 距离阈值 9 / 17，含 5% 滞回；也可用滚轮缩放。`} controls={<>
    <NumberControl label="设置相机距离" value={distance} min={3} max={28} step={0.5} onChange={setDistance} />
    <ToggleControl label="线框观察复杂度" checked={wireframe} onChange={setWireframe} />
  </>}><SceneCanvas camera={[4, 2, 5]}><LodScene distance={distance} wireframe={wireframe} onLevel={setLevel} /></SceneCanvas></ExampleLayout>;
}
