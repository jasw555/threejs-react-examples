import { useCallback, useEffect, useRef, useState } from "react";
import { type ThreeEvent, useThree } from "@react-three/fiber";
import { Edges } from "@react-three/drei";
import { Plane, Vector3 } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, SelectControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";
import { groundCoordinate } from "./math";

interface Position { x: number; z: number }
interface ActiveDrag { index: number; pointerId: number; offset: Vector3; release: () => void; restoreControls: () => void }
interface DragSceneProps { positions: Position[]; selected: number; snap: boolean; onSelect: (index: number) => void; onMove: (index: number, value: Position) => void }
function DragScene({ positions, selected, snap, onSelect, onMove }: DragSceneProps): React.JSX.Element {
  const get = useThree((state) => state.get);
  const active = useRef<ActiveDrag | null>(null);
  const plane = useRef(new Plane(new Vector3(0, 1, 0), 0));
  // 指针射线与无限 XZ 平面相交，坐标不会依赖可见地面网格是否被其他物体挡住。
  const point = useRef(new Vector3());
  const stop = useCallback((): void => {
    // 先清空 active 再释放 capture，避免 lostpointercapture 再次触发 stop 时重复恢复。
    const drag = active.current;
    active.current = null;
    drag?.release();
    drag?.restoreControls();
  }, []);
  useEffect(() => {
    // 指针可能在画布外抬起、被浏览器取消或窗口失焦；这些路径都必须恢复相机控制。
    const finish = (event: PointerEvent): void => { if (event.pointerId === active.current?.pointerId) stop(); };
    window.addEventListener("pointerup", finish); window.addEventListener("pointercancel", finish); window.addEventListener("blur", stop);
    return (): void => { window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", finish); window.removeEventListener("blur", stop); stop(); };
  }, [stop]);
  const begin = (event: ThreeEvent<PointerEvent>, index: number): void => {
    if (event.button !== 0 || active.current || !event.ray.intersectPlane(plane.current, point.current)) return;
    event.stopPropagation(); onSelect(index);
    const controls = get().controls;
    let restoreControls = (): void => {};
    if (controls && "enabled" in controls && typeof controls.enabled === "boolean") {
      const enabled = controls.enabled;
      controls.enabled = false;
      restoreControls = (): void => { controls.enabled = enabled; };
    }
    const target = event.target;
    if (target && "setPointerCapture" in target && typeof target.setPointerCapture === "function") target.setPointerCapture(event.pointerId);
    const release = (): void => {
      if (target && "hasPointerCapture" in target && typeof target.hasPointerCapture === "function" && target.hasPointerCapture(event.pointerId) && "releasePointerCapture" in target && typeof target.releasePointerCapture === "function") target.releasePointerCapture(event.pointerId);
    };
    // 保存首次命中相对物体中心的偏移，拖拽开始时不会把物体瞬移到鼠标正下方。
    active.current = { index, pointerId: event.pointerId, offset: point.current.clone().sub(new Vector3(positions[index].x, 0, positions[index].z)), release, restoreControls };
  };
  const move = (event: ThreeEvent<PointerEvent>): void => {
    if (!active.current || active.current.pointerId !== event.pointerId || !event.ray.intersectPlane(plane.current, point.current)) return;
    event.stopPropagation(); point.current.sub(active.current.offset);
    onMove(active.current.index, { x: groundCoordinate(point.current.x, snap), z: groundCoordinate(point.current.z, snap) });
  };
  return <><mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[10, 10]} /><meshStandardMaterial color="#102637" /></mesh><gridHelper position={[0, 0.01, 0]} args={[10, 20, "#327386", "#224554"]} />{positions.map((position, index) => <mesh key={index} position={[position.x, 0.5, position.z]} castShadow onPointerDown={(event): void => begin(event, index)} onPointerMove={move} onPointerUp={(event): void => { if (event.pointerId === active.current?.pointerId) stop(); }} onPointerCancel={stop} onLostPointerCapture={stop}><boxGeometry args={[0.9, 1, 0.9]} /><meshStandardMaterial color={["#4ad6c5", "#f4ba68", "#8c95fa"][index]} />{selected === index && <Edges color="white" scale={1.01} />}</mesh>)}</>;
}

export function DragExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [positions, setPositions] = useState<Position[]>([{ x: -2, z: 0 }, { x: 0, z: 0 }, { x: 2, z: 0 }]);
  const [selected, setSelected] = useState(0), [snap, setSnap] = useState(true);
  const move = (index: number, value: Position): void => setPositions((previous) => previous.map((position, at) => at === index ? value : position));
  return <ExampleLayout id="drag-controls" onReset={onReset} status={`物体 ${selected + 1} · X ${positions[selected].x.toFixed(2)} / Z ${positions[selected].z.toFixed(2)}。左键拖动物体，空白处旋转视角。`} controls={<><SelectControl label="选中物体" value={String(selected)} onChange={(value): void => setSelected(Number(value))} options={[0, 1, 2].map((value) => ({ value: String(value), label: `物体 ${value + 1}` }))} /><ToggleControl label="吸附到 0.5 米网格" checked={snap} onChange={setSnap} />{(["x", "z"] as const).map((axis) => <NumberControl key={axis} label={`${axis.toUpperCase()} 坐标`} value={positions[selected][axis]} min={-4} max={4} step={snap ? 0.5 : 0.1} onChange={(value): void => move(selected, { ...positions[selected], [axis]: value })} />)}</>}><SceneCanvas camera={[6, 7, 9]} shadows><DragScene positions={positions} selected={selected} snap={snap} onSelect={setSelected} onMove={move} /></SceneCanvas></ExampleLayout>;
}
