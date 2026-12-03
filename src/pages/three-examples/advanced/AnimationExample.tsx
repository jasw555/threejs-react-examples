import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { AnimationClip, AnimationMixer, NumberKeyframeTrack, VectorKeyframeTrack, type AnimationAction, type Group } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { ActionButton, NumberControl, SelectControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";

interface AnimationRigProps { action: string; paused: boolean; speed: number; revision: number }

function AnimationRig({ action, paused, speed, revision }: AnimationRigProps): React.JSX.Element {
  const root = useRef<Group>(null);
  const mixer = useRef<AnimationMixer | null>(null);
  const current = useRef<AnimationAction | null>(null);
  const clips = useMemo((): AnimationClip[] => [
    // 轨道路径遵循 PropertyBinding：.position 指根组，right-arm.rotation[z] 指命名关节。
    new AnimationClip("巡航", 4, [
      new VectorKeyframeTrack(".position", [0, 1, 2, 3, 4], [-1.5, 0, 0, 0, 0.4, -1.5, 1.5, 0, 0, 0, 0.4, 1.5, -1.5, 0, 0]),
      new NumberKeyframeTrack(".rotation[y]", [0, 1, 2, 3, 4], [0, Math.PI / 2, Math.PI, Math.PI * 1.5, Math.PI * 2]),
    ]),
    new AnimationClip("挥手", 2.4, [
      new NumberKeyframeTrack("right-arm.rotation[z]", [0, 0.6, 1.2, 1.8, 2.4], [-0.25, -2.1, -2.7, -2.1, -0.25]),
      new NumberKeyframeTrack(".rotation[y]", [0, 1.2, 2.4], [-0.25, 0.25, -0.25]),
    ]),
    new AnimationClip("弹跳", 1.6, [
      new VectorKeyframeTrack(".position", [0, 0.4, 0.8, 1.2, 1.6], [0, 0, 0, 0, 1.6, 0, 0, 0, 0, 0, 0.7, 0, 0, 0, 0]),
      new VectorKeyframeTrack(".scale", [0, 0.2, 0.4, 0.8, 1.6], [1.1, 0.8, 1.1, 0.9, 1.1, 0.9, 1, 1, 1, 1.1, 0.8, 1.1, 1.1, 0.8, 1.1]),
    ]),
  ], []);
  useEffect((): (() => void) | undefined => {
    // Mixer 只绑定本次场景的根节点。卸载先停止动作再 uncacheRoot，解除对节点与轨道的引用。
    const target = root.current;
    if (!target) return undefined;
    const instance = new AnimationMixer(target);
    mixer.current = instance;
    return (): void => { instance.stopAllAction(); instance.uncacheRoot(target); mixer.current = null; current.current = null; };
  }, []);
  useEffect((): void => {
    // reset 可重新播放已结束/已淡出的同一个 Action；淡入淡出由 Mixer 时间推进，暂停时也冻结过渡。
    const instance = mixer.current;
    const clip = clips.find((item: AnimationClip): boolean => item.name === action);
    if (!instance || !clip) return;
    current.current?.fadeOut(0.2);
    current.current = instance.clipAction(clip).reset().fadeIn(0.2).play();
    instance.update(0);
  }, [action, clips, revision]);
  useFrame((_state, delta: number): void => {
    // 将速度交给 Mixer 的 timeScale；限制长帧，避免切回后台标签页后一次跨越整个动作。
    if (mixer.current) { mixer.current.timeScale = speed; if (!paused) mixer.current.update(Math.min(delta, 0.1)); }
  });
  return <group ref={root}>
    <mesh castShadow><boxGeometry args={[1.1, 1.3, 0.7]} /><meshStandardMaterial color="#64d9de" metalness={0.2} roughness={0.4} /></mesh>
    <mesh position={[0, 1.05, 0]} castShadow><boxGeometry args={[0.85, 0.65, 0.75]} /><meshStandardMaterial color="#d8f9ff" /></mesh>
    {[-0.2, 0.2].map((x: number): React.JSX.Element => <mesh key={x} position={[x, 1.08, 0.39]}><sphereGeometry args={[0.075, 16, 12]} /><meshBasicMaterial color="#133141" /></mesh>)}
    <group name="right-arm" position={[0.72, 0.42, 0]} rotation={[0, 0, -0.25]}><mesh position={[0, -0.42, 0]} castShadow><boxGeometry args={[0.25, 0.9, 0.35]} /><meshStandardMaterial color="#ffbb77" /></mesh></group>
    <mesh position={[-0.73, 0, 0]} rotation={[0, 0, -0.2]} castShadow><boxGeometry args={[0.25, 1, 0.35]} /><meshStandardMaterial color="#ffbb77" /></mesh>
    {[-0.3, 0.3].map((x: number): React.JSX.Element => <mesh key={x} position={[x, -1, 0]} castShadow><boxGeometry args={[0.32, 0.75, 0.5]} /><meshStandardMaterial color="#32838f" /></mesh>)}
  </group>;
}

export function AnimationExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [action, setAction] = useState("巡航");
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [revision, setRevision] = useState(0);
  return <ExampleLayout id="animation" onReset={onReset} status={`AnimationMixer · ${action}关键帧 · ${paused ? "已暂停" : "播放中"}`} controls={<>
    <SelectControl label="关键帧动作" value={action} options={["巡航", "挥手", "弹跳"].map((value: string) => ({ value, label: value }))} onChange={setAction} />
    <NumberControl label="播放速度" value={speed} min={0.2} max={3} step={0.1} unit="×" onChange={setSpeed} />
    <ToggleControl label="暂停动画" checked={paused} onChange={setPaused} />
    <ActionButton onClick={(): void => { setRevision((value: number): number => value + 1); setPaused(false); }}>从头播放</ActionButton>
  </>}><SceneCanvas camera={[6, 4, 7]} shadows>
    <AnimationRig action={action} speed={speed} paused={paused} revision={revision} />
    <mesh position={[0, -1.45, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[16, 16]} /><meshStandardMaterial color="#183044" /></mesh>
    <gridHelper args={[16, 16, "#3c6075", "#284353"]} position={[0, -1.43, 0]} />
  </SceneCanvas></ExampleLayout>;
}
