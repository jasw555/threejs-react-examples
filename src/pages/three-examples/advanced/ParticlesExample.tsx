import { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { PointMaterial } from "@react-three/drei";
import { AdditiveBlending, type Points } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";
import { createGalaxyData } from "./galaxyData";

interface GalaxyProps { count: number; size: number; speed: number; paused: boolean }

function Galaxy({ count, size, speed, paused }: GalaxyProps): React.JSX.Element {
  const points = useRef<Points>(null);
  const data = useMemo(() => createGalaxyData(count), [count]);
  // 位置/颜色缓冲只由数量决定；动画仅修改 Points 的模型矩阵，不逐帧重传数万个顶点。
  useFrame((_state, delta: number): void => {
    if (points.current && !paused) points.current.rotation.y += Math.min(delta, 0.1) * speed * 0.18;
  });
  return <points ref={points}>
    <bufferGeometry key={count}>
      <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
      <bufferAttribute attach="attributes-color" args={[data.colors, 3]} />
    </bufferGeometry>
    {/* 粒子使用加法混合叠亮；不写深度可避免透明点之间互相切出方形边缘。 */}
    <PointMaterial size={size} vertexColors transparent opacity={0.85} depthWrite={false} blending={AdditiveBlending} sizeAttenuation />
  </points>;
}

export function ParticlesExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [count, setCount] = useState(12_000);
  const [size, setSize] = useState(0.035);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  return <ExampleLayout id="particles" onReset={onReset} status={`${count.toLocaleString()} 个合成粒子 · 四旋臂星系 · ${paused ? "已暂停" : "旋转中"}`} controls={<>
    <NumberControl label="粒子数量" value={count} min={2000} max={30_000} step={2000} onChange={setCount} />
    <NumberControl label="粒子大小" value={size} min={0.015} max={0.09} step={0.005} onChange={setSize} />
    <NumberControl label="旋转速度" value={speed} min={0.1} max={3} step={0.1} unit="×" onChange={setSpeed} />
    <ToggleControl label="暂停旋转" checked={paused} onChange={setPaused} />
  </>}><SceneCanvas camera={[7, 6, 8]} lighting={false}>
    <Galaxy count={count} size={size} speed={speed} paused={paused} />
  </SceneCanvas></ExampleLayout>;
}
