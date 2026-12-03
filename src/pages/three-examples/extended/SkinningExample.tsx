import { useEffect, useMemo, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Bone, CylinderGeometry, Float32BufferAttribute, MeshStandardMaterial, Skeleton, SkeletonHelper, SkinnedMesh, Uint16BufferAttribute } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";
import { skinInfluence } from "./math";

function Skin({ bend, animate, helper }: { bend: number; animate: boolean; helper: boolean }): React.JSX.Element {
  const rig = useMemo(() => {
    // CylinderGeometry 原点在中心，先把底部移到 y=0，让高度直接映射到 0～4 的骨骼坐标。
    const geometry = new CylinderGeometry(0.48, 0.48, 4, 24, 40, false);
    geometry.translate(0, 2, 0);
    const indices: number[] = [], weights: number[] = [];
    for (let index = 0; index < geometry.attributes.position.count; index += 1) {
      const influence = skinInfluence(geometry.attributes.position.getY(index));
      indices.push(...influence.indices); weights.push(...influence.weights);
    }
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(indices, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    // 每个顶点需要四槽索引/权重；本示例仅启用相邻两槽，其余为零，且权重和始终为 1。
    const bones = Array.from({ length: 5 }, (): Bone => new Bone());
    bones.forEach((bone, index): void => { if (index > 0) { bone.position.y = 1; bones[index - 1].add(bone); } });
    const material = new MeshStandardMaterial({ color: "#60dcca", roughness: 0.35 });
    const mesh = new SkinnedMesh(geometry, material);
    mesh.add(bones[0]);
    const skeleton = new Skeleton(bones);
    // bind 会记录初始逆矩阵。后续只旋转骨骼，Shader 结合逆绑定矩阵计算顶点新位置。
    mesh.bind(skeleton);
    // 网格弯曲后的范围每帧变化，关闭静态包围体裁剪。
    mesh.frustumCulled = false;
    const wire = new SkeletonHelper(mesh);
    (Array.isArray(wire.material) ? wire.material : [wire.material]).forEach((item): void => { item.depthTest = false; });
    wire.renderOrder = 2;
    return { mesh, bones, skeleton, wire };
  }, []);
  useEffect(() => (): void => { rig.mesh.geometry.dispose(); rig.mesh.material.dispose(); rig.skeleton.dispose(); rig.wire.dispose(); }, [rig]);
  // primitive 的资源由这里显式持有，除几何/材质外还要释放骨骼纹理与 SkeletonHelper 的线资源。
  useFrame(({ clock }): void => {
    rig.bones.slice(1).forEach((bone, index): void => { bone.rotation.z = bend * Math.PI / 180 * (animate ? Math.sin(clock.elapsedTime * 1.4 + index * 0.45) : 1); });
  });
  // SkeletonHelper 已引用骨骼根节点的世界矩阵，必须放在未偏移的场景根层。
  return <><group position={[0, -2, 0]}><primitive object={rig.mesh} dispose={null} /><gridHelper args={[10, 20, "#235264", "#173143"]} /></group>{helper && <primitive object={rig.wire} dispose={null} />}</>;
}

export function SkinningExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [bend, setBend] = useState(28), [animate, setAnimate] = useState(true), [helper, setHelper] = useState(true);
  return <ExampleLayout id="skinning" onReset={onReset} status="5 根骨骼 · 每个顶点混合相邻 2 根骨骼的权重。关闭动画可观察静态弯曲。" controls={<><NumberControl label="关节弯曲" value={bend} min={-50} max={50} step={1} unit="°" onChange={setBend} /><ToggleControl label="播放骨骼动画" checked={animate} onChange={setAnimate} /><ToggleControl label="显示骨骼" checked={helper} onChange={setHelper} /></>}><SceneCanvas camera={[6, 3, 8]}><Skin bend={bend} animate={animate} helper={helper} /></SceneCanvas></ExampleLayout>;
}
