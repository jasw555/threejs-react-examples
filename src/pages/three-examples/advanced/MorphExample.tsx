import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { Mesh } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";
import { createMorphGeometry } from "./morphGeometry";

interface MorphObjectProps { cube: number; wave: number; automatic: boolean; wireframe: boolean }

function MorphObject({ cube, wave, automatic, wireframe }: MorphObjectProps): React.JSX.Element {
  const mesh = useRef<Mesh>(null);
  const geometry = useMemo(() => createMorphGeometry(), []);
  const elapsed = useRef(0);
  // 几何目标只构建一次；每帧只写两个 influence，顶点位置与法线混合在 GPU 完成。
  useEffect((): (() => void) => (): void => geometry.dispose(), [geometry]);
  useFrame((_state, delta: number): void => {
    const weights = mesh.current?.morphTargetInfluences;
    if (!weights) return;
    if (automatic) elapsed.current += Math.min(delta, 0.1);
    // 自动模式使波纹权重与立方体权重互补；手动模式允许两者独立叠加，几何包围体已覆盖该范围。
    weights[0] = automatic ? (Math.sin(elapsed.current) + 1) / 2 : cube;
    weights[1] = automatic ? (Math.cos(elapsed.current * 0.7) + 1) / 2 * (1 - weights[0]) : wave;
  });
  return <mesh ref={mesh} args={[geometry]}><meshStandardMaterial color="#77dce6" metalness={0.25} roughness={0.32} wireframe={wireframe} /></mesh>;
}

export function MorphExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [cube, setCube] = useState(0.35);
  const [wave, setWave] = useState(0);
  const [automatic, setAutomatic] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  return <ExampleLayout id="morph" onReset={onReset} status={automatic ? "自动混合两个 morph target；关闭自动模式后使用滑块权重。" : "真实 morphAttributes.position / normal；权重直接驱动 GPU 顶点变形。"} controls={<>
    <NumberControl label="立方体目标权重" value={cube} min={0} max={1} step={0.01} onChange={setCube} />
    <NumberControl label="波纹目标权重" value={wave} min={0} max={1} step={0.01} onChange={setWave} />
    <ToggleControl label="自动混合变形" checked={automatic} onChange={setAutomatic} />
    <ToggleControl label="显示拓扑线框" checked={wireframe} onChange={setWireframe} />
  </>}><SceneCanvas camera={[5, 3, 6]}><MorphObject cube={cube} wave={wave} automatic={automatic} wireframe={wireframe} /><gridHelper args={[12, 18, "#31556e", "#1e3a4d"]} position={[0, -2.6, 0]} /></SceneCanvas></ExampleLayout>;
}
