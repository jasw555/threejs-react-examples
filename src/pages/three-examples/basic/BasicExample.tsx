import { useMemo, useState } from "react";
import { Html, Environment, Lightformer, OrthographicCamera, PerspectiveCamera, Edges, useCursor } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { Group } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { ActionButton, NumberControl, SelectControl, ToggleControl } from "../controls";
import type { ExamplePageProps, ExperimentProps } from "../types";
import { TransformGizmo } from "./TransformGizmo";

function Floor(): React.JSX.Element {
  // Three.js 平面默认位于 XY；绕 X 轴 -90° 后作为 XZ 地面。网格略抬高以免深度闪烁。
  return <><mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.25, 0]} receiveShadow><planeGeometry args={[16, 16]} /><meshStandardMaterial color="#193047" roughness={0.9} /></mesh><gridHelper args={[16, 16, "#416378", "#2b475d"]} position={[0, -1.24, 0]} /></>;
}

function Label({ text, position }: { text: string; position: [number, number, number] }): React.JSX.Element {
  // 这里是说明文字而非可拾取对象；关闭鼠标命中，并限制层级使其始终低于控制面板。
  return <Html center position={position} style={{ pointerEvents: "none", whiteSpace: "nowrap", fontSize: 11, color: "#adc8d8", padding: "5px 9px", borderRadius: 4, background: "#081726cc" }} zIndexRange={[1, 0]}>{text}</Html>;
}

function GeometryExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [shape, setShape] = useState("torus");
  const [detail, setDetail] = useState(2);
  const [wireframe, setWireframe] = useState(false);
  const [normal, setNormal] = useState(true);
  const [flat, setFlat] = useState(false);
  const segments = (detail + 1) * 8;
  // 细分数量通过 geometry.args 传给 R3F，参数变化时旧几何会被释放并重新构建。
  return <ExampleLayout id="geometries" onReset={onReset} status="法线着色将表面朝向映射为 RGB；线框显示真实三角网。" controls={<>
    <SelectControl label="几何类型" value={shape} options={[{ label: "环面结", value: "torus" }, { label: "球体", value: "sphere" }, { label: "二十面体", value: "icosahedron" }, { label: "盒体", value: "box" }]} onChange={setShape} />
    <NumberControl label="细分等级" value={detail} min={0} max={4} step={1} onChange={setDetail} />
    <ToggleControl label="法线着色" checked={normal} onChange={setNormal} /><ToggleControl label="显示线框" checked={wireframe} onChange={setWireframe} /><ToggleControl label="平面着色" checked={flat} onChange={setFlat} />
  </>}><SceneCanvas shadows><mesh castShadow>
    {shape === "torus" ? <torusKnotGeometry args={[0.9, 0.3, segments * 4, segments]} /> : shape === "sphere" ? <sphereGeometry args={[1.2, segments, segments]} /> : shape === "icosahedron" ? <icosahedronGeometry args={[1.25, detail]} /> : <boxGeometry args={[1.8, 1.8, 1.8, detail + 1, detail + 1, detail + 1]} />}
    {/* flatShading 属于 Shader 编译分支，切换时重建材质，而非只改变一个 JS 字段。 */}
    {normal ? <meshNormalMaterial key={String(flat)} wireframe={wireframe} flatShading={flat} /> : <meshStandardMaterial key={String(flat)} color="#69dccb" wireframe={wireframe} flatShading={flat} roughness={0.35} />}
  </mesh><Floor /></SceneCanvas></ExampleLayout>;
}

function MaterialsExample({ onReset }: ExamplePageProps): React.JSX.Element {
  // 粗糙度/金属度是材质 uniform；清漆、透射跨越 0 时由 Three.js 的物理材质 setter 更新编译版本。
  // Environment 的 children 生成一次本地立方环境贴图，Lightformer 作为灯板被采样，无外部 HDR。
  const [roughness, setRoughness] = useState(0.22);
  const [metalness, setMetalness] = useState(0.7);
  const [coat, setCoat] = useState(0.8);
  const [transmission, setTransmission] = useState(0.88);
  return <ExampleLayout id="materials" onReset={onReset} status="中间球体响应金属度、粗糙度与清漆；右侧球体响应透射。环境光由本地灯板生成，无需 HDR 下载。" controls={<>
    <NumberControl label="金属度" min={0} max={1} step={0.01} value={metalness} onChange={setMetalness} /><NumberControl label="粗糙度" min={0} max={1} step={0.01} value={roughness} onChange={setRoughness} /><NumberControl label="清漆" min={0} max={1} step={0.01} value={coat} onChange={setCoat} /><NumberControl label="玻璃透射" min={0} max={1} step={0.01} value={transmission} onChange={setTransmission} />
  </>}><SceneCanvas camera={[7, 4, 9]} shadows>
    <Environment resolution={128} frames={1}><Lightformer position={[0, 4, -2]} rotation={[Math.PI / 2, 0, 0]} scale={[8, 3, 1]} intensity={4} /><Lightformer position={[-4, 1, 0]} rotation={[0, Math.PI / 2, 0]} scale={[3, 5, 1]} color="#b0ddff" intensity={3} /><Lightformer position={[4, 2, 2]} rotation={[0, -Math.PI / 2, 0]} scale={[2, 5, 1]} intensity={3} /></Environment>
    <mesh position={[-2.5, 0, 0]} castShadow><sphereGeometry args={[1, 48, 32]} /><meshStandardMaterial color="#ec9e72" roughness={0.65} metalness={0} /></mesh>
    <mesh castShadow><sphereGeometry args={[1, 48, 32]} /><meshPhysicalMaterial color="#70ccdf" metalness={metalness} roughness={roughness} clearcoat={coat} clearcoatRoughness={0.12} /></mesh>
    <mesh position={[2.5, 0, 0]}><sphereGeometry args={[1, 48, 32]} /><meshPhysicalMaterial color="#ccf4ff" roughness={0.06} transmission={transmission} thickness={1.2} ior={1.5} /></mesh>
    <mesh position={[2.5, 0, -1.4]}><torusKnotGeometry args={[0.55, 0.18, 72, 12]} /><meshStandardMaterial color="#f09167" /></mesh>
    <Label position={[-2.5, -0.9, 1.3]} text="塑料 · 参照" /><Label position={[0, -0.9, 1.3]} text="可调金属 / 清漆" /><Label position={[2.5, -0.9, 1.3]} text="透射玻璃" /><Floor />
  </SceneCanvas></ExampleLayout>;
}

function LightingExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [kind, setKind] = useState("spot");
  const [intensity, setIntensity] = useState(4);
  const [angle, setAngle] = useState(40);
  const [height, setHeight] = useState(5);
  const [shadow, setShadow] = useState(true);
  const position: [number, number, number] = [Math.cos(angle * Math.PI / 180) * 4, height, Math.sin(angle * Math.PI / 180) * 4];
  // 用 XZ 平面极坐标移动灯位；点光/聚光有距离衰减，所以演示强度做固定倍率便于肉眼比较。
  return <ExampleLayout id="lighting" onReset={onReset} status="阴影需要光源投射、物体投射和地面接收三者配合；移动灯位可观察阴影方向与长度。" controls={<>
    <SelectControl label="光源类型" value={kind} options={[{ label: "聚光灯", value: "spot" }, { label: "平行光", value: "directional" }, { label: "点光源", value: "point" }]} onChange={setKind} /><NumberControl label="光照强度" min={0} max={8} step={0.1} value={intensity} onChange={setIntensity} /><NumberControl label="灯位方位" min={0} max={360} step={1} unit="°" value={angle} onChange={setAngle} /><NumberControl label="灯位高度" min={2} max={9} step={0.1} value={height} onChange={setHeight} /><ToggleControl label="投射阴影" checked={shadow} onChange={setShadow} />
  </>}><SceneCanvas lighting={false} shadows><ambientLight intensity={0.3} />
    {kind === "directional" ? <directionalLight position={position} intensity={intensity} castShadow={shadow} shadow-mapSize={[1024, 1024]} shadow-normalBias={0.03} /> : kind === "spot" ? <spotLight position={position} intensity={intensity * 30} angle={0.7} penumbra={0.35} castShadow={shadow} shadow-mapSize={[1024, 1024]} shadow-normalBias={0.03} /> : <pointLight position={position} intensity={intensity * 35} castShadow={shadow} shadow-mapSize={[512, 512]} shadow-normalBias={0.03} />}
    <mesh position={position}><sphereGeometry args={[0.1, 12, 8]} /><meshBasicMaterial color="#ffe4a3" /></mesh>
    <mesh position={[-1.7, -0.25, 0]} castShadow receiveShadow><boxGeometry args={[1.4, 2, 1.4]} /><meshStandardMaterial color="#6dcdd7" /></mesh><mesh position={[1.2, -0.1, 0]} castShadow receiveShadow><torusKnotGeometry args={[0.85, 0.28, 96, 16]} /><meshStandardMaterial color="#e0a47b" roughness={0.45} /></mesh><Floor />
  </SceneCanvas></ExampleLayout>;
}

function CamerasExample({ onReset }: ExamplePageProps): React.JSX.Element {
  // makeDefault 在挂载时替换 R3F 当前相机、卸载时还原；OrbitControls 自动使用最新相机。
  // 正交相机的 zoom 控制单位场景长度对应的像素比例，fov 只影响透视相机。
  const [kind, setKind] = useState("perspective");
  const [fov, setFov] = useState(45);
  const [zoom, setZoom] = useState(55);
  return <ExampleLayout id="cameras" onReset={onReset} status={kind === "perspective" ? "三个立方体边长相同。透视相机呈现近大远小，视场角越大透视越明显。" : "正交相机中同尺寸物体不随距离缩小，常用于工程图和等轴视图。"} controls={<>
    <SelectControl label="投影方式" value={kind} options={[{ label: "透视相机", value: "perspective" }, { label: "正交相机", value: "orthographic" }]} onChange={setKind} />{kind === "perspective" ? <NumberControl label="垂直视场角" value={fov} min={20} max={85} step={1} unit="°" onChange={setFov} /> : <NumberControl label="正交缩放" value={zoom} min={25} max={110} step={1} onChange={setZoom} />}
  </>}><SceneCanvas camera={[7, 5, 9]} shadows>
    {kind === "perspective" ? <PerspectiveCamera makeDefault position={[7, 5, 9]} fov={fov} near={0.1} far={100} /> : <OrthographicCamera makeDefault position={[7, 5, 9]} zoom={zoom} near={0.1} far={100} />}
    {[-1, 0, 1].map((index: number) => <group key={index} position={[index * 2, -0.5, index * 2.5]}><mesh castShadow><boxGeometry args={[1.5, 1.5, 1.5]} /><meshStandardMaterial color={index === -1 ? "#5bcbbf" : index === 0 ? "#619ad8" : "#e5aa74"} /></mesh><Label text="边长 1.5" position={[0, 1.1, 0]} /></group>)}<Floor />
  </SceneCanvas></ExampleLayout>;
}

const PICK_OBJECTS = Array.from({ length: 9 }, (_, index: number) => ({ id: `object-${index + 1}`, name: `展品 ${String(index + 1).padStart(2, "0")}`, x: (index % 3 - 1) * 2.3, z: (Math.floor(index / 3) - 1) * 2.3, kind: index % 3, value: 12 + index * 7 }));

function PickObjects({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }): React.JSX.Element {
  const [hovered, setHovered] = useState<string | null>(null);
  useCursor(hovered !== null);
  // R3F 的 click 命中并不保证指针未拖动；容许 3px 轻微抖动，同时阻止后方物体收到同一次点击。
  const select = (event: ThreeEvent<MouseEvent>, id: string): void => { event.stopPropagation(); if (event.delta <= 3) onSelect(id); };
  return <>{PICK_OBJECTS.map((item) => <mesh key={item.id} position={[item.x, -0.45, item.z]} scale={hovered === item.id ? 1.08 : 1} castShadow onClick={(event): void => select(event, item.id)} onPointerOver={(event): void => { event.stopPropagation(); setHovered(item.id); }} onPointerOut={(): void => setHovered(null)}>
    {item.kind === 0 ? <boxGeometry args={[1.1, 1.1, 1.1]} /> : item.kind === 1 ? <sphereGeometry args={[0.7, 24, 16]} /> : <coneGeometry args={[0.72, 1.4, 5]} />}
    <meshStandardMaterial color={selected === item.id ? "#ffc17b" : hovered === item.id ? "#a6f7e8" : "#409cb7"} emissive={selected === item.id ? "#8e541f" : "#041423"} roughness={0.4} />
    {selected === item.id && <Edges color="#ffe7b1" />}
  </mesh>)}</>;
}

function PickingExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [selected, setSelected] = useState<string | null>(null);
  const item = PICK_OBJECTS.find((object): boolean => object.id === selected);
  return <ExampleLayout id="picking" onReset={onReset} status={item ? `${item.name}\n形状：${["盒体", "球体", "棱锥"][item.kind]}\n演示指标：${item.value}\n世界位置：(${item.x}, -0.45, ${item.z})\n指标为合成数据；高亮只改变当前物体。` : "悬停观察反馈，点击物体读取信息；拖动镜头不会触发拾取。也可用下拉框选择。"} controls={<>
    <SelectControl label="选择对象" value={selected ?? ""} options={[{ label: "未选择", value: "" }, ...PICK_OBJECTS.map((object) => ({ label: object.name, value: object.id }))]} onChange={(value: string): void => setSelected(value || null)} /><ActionButton onClick={(): void => setSelected(null)}>清空选择</ActionButton>
  </>}><SceneCanvas shadows><PickObjects selected={selected} onSelect={setSelected} /><Floor /></SceneCanvas></ExampleLayout>;
}

function TransformExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [mode, setMode] = useState<"translate" | "rotate" | "scale">("translate");
  const [local, setLocal] = useState(false);
  const [snap, setSnap] = useState(false);
  const [readout, setReadout] = useState("拖动彩色轴向手柄编辑物体。操作手柄时相机控制会自动暂停。");
  const [object] = useState((): Group => new Group());
  // 编辑对象与读数共用同一个稳定的 Group，控制面板更新不会重建网格。
  const editableObject = useMemo((): React.JSX.Element => <primitive object={object}><mesh castShadow><boxGeometry args={[1.8, 1.4, 1.2]} /><meshStandardMaterial color="#53b7c4" roughness={0.35} /></mesh><mesh position={[0.7, 0.8, 0.4]} castShadow><sphereGeometry args={[0.32, 20, 16]} /><meshStandardMaterial color="#f0b07c" /></mesh></primitive>, [object]);
  const report = (): void => {
    const group = object;
    const format = (values: number[]): string => values.map((value: number): string => value.toFixed(2)).join(", ");
    setReadout(`位置：${format(group.position.toArray())}\n旋转：${format([group.rotation.x, group.rotation.y, group.rotation.z].map((value: number): number => value * 180 / Math.PI))}°\n缩放：${format(group.scale.toArray())}`);
  };
  return <ExampleLayout id="transform" onReset={onReset} status={readout} controls={<>
    <SelectControl label="编辑模式" value={mode} options={[{ label: "平移", value: "translate" }, { label: "旋转", value: "rotate" }, { label: "缩放", value: "scale" }]} onChange={(value: string): void => { if (value === "translate" || value === "rotate" || value === "scale") setMode(value); }} /><ToggleControl label="使用局部坐标" checked={local} onChange={setLocal} /><ToggleControl label="吸附（0.5 / 15° / 0.25）" checked={snap} onChange={setSnap} />
  </>}><SceneCanvas shadows>{editableObject}<TransformGizmo object={object} mode={mode} local={local} snap={snap} onObjectChange={report} /><Floor /></SceneCanvas></ExampleLayout>;
}

export function BasicExample({ id, onReset }: ExperimentProps): React.JSX.Element {
  if (id === "geometries") return <GeometryExample onReset={onReset} />;
  if (id === "materials") return <MaterialsExample onReset={onReset} />;
  if (id === "lighting") return <LightingExample onReset={onReset} />;
  if (id === "cameras") return <CamerasExample onReset={onReset} />;
  if (id === "picking") return <PickingExample onReset={onReset} />;
  return <TransformExample onReset={onReset} />;
}
