import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { Color, Object3D, type InstancedMesh } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { ActionButton, NumberControl } from "../controls";
import type { ExamplePageProps } from "../types";
import { pickedInstance } from "./pickingMath";

function instanceColor(index: number, columns: number): Color {
  return new Color().setHSL(0.48 + index % columns / columns * 0.18, 0.7, 0.52);
}

interface PickableInstancesProps { count: number; selected: number | null; onSelect: (index: number | null) => void }

function PickableInstances({ count, selected, onSelect }: PickableInstancesProps): React.JSX.Element {
  const mesh = useRef<InstancedMesh>(null);
  const previous = useRef<number | null>(null);
  const dummy = useMemo(() => new Object3D(), []);
  const columns = Math.ceil(Math.sqrt(count));
  const step = 10 / columns;
  // 所有实例共用盒体几何；每个矩阵只编码位置和 Y 轴高度，数量改变时一次性初始化。
  useLayoutEffect((): void => {
    const object = mesh.current;
    if (!object) return;
    for (let index = 0; index < count; index += 1) {
      const height = 0.2 + (Math.sin(index * 1.7) + 1) * 0.7;
      dummy.position.set((index % columns + 0.5) * step - 5, height / 2, (Math.floor(index / columns) + 0.5) * step - 5);
      dummy.scale.set(1, height, 1);
      dummy.updateMatrix();
      object.setMatrixAt(index, dummy.matrix);
      object.setColorAt(index, instanceColor(index, columns));
    }
    object.instanceMatrix.needsUpdate = true;
    if (object.instanceColor) object.instanceColor.needsUpdate = true;
    object.computeBoundingSphere();
    // setMatrixAt 不会自动扩展包围球；显式更新后视锥裁剪与 Raycaster 才能覆盖整个实例群。
    previous.current = null;
  }, [columns, count, dummy, step]);
  useLayoutEffect((): void => {
    // 选择改变时仅还原上次颜色、写入当前颜色；无须重建全部实例矩阵。
    const object = mesh.current;
    if (!object) return;
    if (previous.current !== null && previous.current < count) object.setColorAt(previous.current, instanceColor(previous.current, columns));
    if (selected !== null && selected < count) object.setColorAt(selected, new Color("#ffcc63"));
    if (object.instanceColor) object.instanceColor.needsUpdate = true;
    previous.current = selected;
  }, [columns, count, selected]);
  const pick = (event: ThreeEvent<MouseEvent>): void => {
    event.stopPropagation();
    const index = pickedInstance(event.delta, event.instanceId, count);
    if (index !== null) onSelect(index);
  };
  return <instancedMesh key={count} ref={mesh} args={[undefined, undefined, count]} onClick={pick} onPointerMissed={(): void => onSelect(null)}>
    <boxGeometry args={[step * 0.72, 1, step * 0.72]} /><meshStandardMaterial roughness={0.5} metalness={0.15} />
  </instancedMesh>;
}

export function InstancedPickingExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [count, setCount] = useState(2000);
  const [selected, setSelected] = useState<number | null>(null);
  return <ExampleLayout id="instanced-picking" onReset={onReset} status={selected === null ? `${count} 个实例共享几何与材质；点击任一柱体读取真实 instanceId。` : `已选实例 #${selected} · 只更新该实例颜色；点击其他柱体可切换。`} controls={<>
    <NumberControl label="实例数量" value={count} min={1000} max={5000} step={1000} onChange={(value: number): void => { setCount(value); setSelected(null); }} />
    <NumberControl label="按编号选择实例" value={selected ?? 0} min={0} max={count - 1} step={1} onChange={setSelected} />
    <ActionButton onClick={(): void => setSelected(null)}>清除选择</ActionButton>
  </>}><SceneCanvas camera={[9, 8, 11]}><PickableInstances count={count} selected={selected} onSelect={setSelected} /><gridHelper args={[12, 24, "#3a5a70", "#193548"]} position={[0, -0.015, 0]} /></SceneCanvas></ExampleLayout>;
}
