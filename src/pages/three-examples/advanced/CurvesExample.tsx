import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import { Vector3, type CatmullRomCurve3, type Group } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, SelectControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";
import { advanceCurveProgress, createFlightCurve } from "./curveMath";

interface CurveSceneProps { curve: CatmullRomCurve3; speed: number; paused: boolean; showPath: boolean }

function CurveScene({ curve, speed, paused, showPath }: CurveSceneProps): React.JSX.Element {
  const mover = useRef<Group>(null);
  const progress = useRef(0);
  const forward = useMemo(() => new Vector3(0, 1, 0), []);
  // ConeGeometry 的尖端朝本地 +Y，必须将此轴旋转到路径切线；不是沿默认 +Z 朝向处理。
  const point = useMemo(() => new Vector3(), []);
  const tangent = useMemo(() => new Vector3(), []);
  const line = useMemo(() => curve.getSpacedPoints(240), [curve]);
  const length = useMemo((): number => curve.getLength(), [curve]);
  // 切换路径重新从首点起步；显示路线只影响辅助网格，不影响运动本身。
  useEffect((): void => { progress.current = 0; }, [curve]);
  useFrame((_state, delta: number): void => {
    if (!mover.current) return;
    if (!paused) progress.current = advanceCurveProgress(progress.current, delta, speed, length);
    curve.getPointAt(progress.current, point);
    curve.getTangentAt(progress.current, tangent);
    // 复用 Vector3 避免帧循环分配；单位向量四元数直接表达“本地朝向 → 世界切线”。
    mover.current.position.copy(point);
    mover.current.quaternion.setFromUnitVectors(forward, tangent.normalize());
  });
  return <>
    {showPath && <><Line points={line} color="#58cfe5" lineWidth={2} />{curve.points.map((position: Vector3, index: number): React.JSX.Element => <mesh key={index} position={position}><sphereGeometry args={[0.09, 16, 12]} /><meshBasicMaterial color="#f7bd7e" /></mesh>)}</>}
    <group ref={mover}><mesh><coneGeometry args={[0.28, 0.9, 24]} /><meshStandardMaterial color="#ffc06e" metalness={0.3} roughness={0.3} /></mesh><mesh position={[0, -0.45, 0]}><sphereGeometry args={[0.14, 16, 12]} /><meshBasicMaterial color="#b7faff" /></mesh></group>
    <gridHelper args={[12, 24, "#375a74", "#203c50"]} position={[0, -0.35, 0]} />
  </>;
}

export function CurvesExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [shape, setShape] = useState("loop");
  const [speed, setSpeed] = useState(3);
  const [paused, setPaused] = useState(false);
  const [showPath, setShowPath] = useState(true);
  const curve = useMemo(() => createFlightCurve(shape), [shape]);
  return <ExampleLayout id="curves" onReset={onReset} status={`CatmullRomCurve3 · 路径长 ${curve.getLength().toFixed(1)} · 物体朝向实时跟随切线。`} controls={<>
    <SelectControl label="路径形状" value={shape} options={[{ label: "起伏环线", value: "loop" }, { label: "空间 8 字", value: "eight" }]} onChange={setShape} />
    <NumberControl label="移动速度" value={speed} min={0.5} max={8} step={0.5} unit="单位/秒" onChange={setSpeed} />
    <ToggleControl label="显示路线与控制点" checked={showPath} onChange={setShowPath} />
    <ToggleControl label="暂停移动" checked={paused} onChange={setPaused} />
  </>}><SceneCanvas camera={[7, 6, 8]}><CurveScene curve={curve} speed={speed} paused={paused} showPath={showPath} /></SceneCanvas></ExampleLayout>;
}
