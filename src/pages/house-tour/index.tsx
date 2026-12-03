import { useCallback, useMemo, useRef, useState } from "react";
import { Html, Line } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { DoubleSide, type Mesh } from "three";
import { SceneCanvas } from "../three-examples/SceneCanvas";
import type { ExamplePageProps } from "../three-examples/types";
import { HOUSE_ROOMS, HOUSE_START, type HousePoint } from "./houseData";
import { findWalkPath, getRoomAt, isWalkable } from "./navigation";
import { HouseCamera, type HouseCommand, type HouseMode, type HousePose } from "./HouseCamera";
import { HouseModel } from "./HouseModel";
import { HousePlan } from "./HousePlan";
import { createFloorClickGuard } from "./floorGesture";
import styles from "./index.module.scss";

interface DestinationProps { point: HousePoint; moving: boolean }

/** 标记贴近地板但略抬高，避免深度闪烁；动画不经 React 状态更新。 */
function Destination({ point, moving }: DestinationProps): React.JSX.Element {
  const ring = useRef<Mesh>(null);
  useFrame(({ clock }): void => {
    if (ring.current) ring.current.scale.setScalar(moving ? 1 + Math.sin(clock.elapsedTime * 4) * 0.14 : 1);
  });
  return <group position={[point[0], 0.045, point[1]]}>
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.18, 0.23, 40]} />
      <meshBasicMaterial color="#36b896" side={DoubleSide} transparent opacity={0.95} depthWrite={false} />
    </mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[0.055, 24]} />
      <meshBasicMaterial color="#237966" side={DoubleSide} />
    </mesh>
  </group>;
}

/** 完全由本地几何生成的户型，不依赖全景图切换；相机位置在同一个三维空间内连续改变。 */
export function HouseTourExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [mode, setMode] = useState<HouseMode>("overview");
  // 与相机共用一个手势记录器：原生指针事件记录全过程，R3F 地板 click 决定是否导航。
  const [clickGuard] = useState(createFloorClickGuard);
  const [command, setCommand] = useState<HouseCommand | null>({ id: 0, type: "overview" });
  const [pose, setPose] = useState<HousePose>({ point: HOUSE_START, yaw: 0 });
  const [path, setPath] = useState<HousePoint[]>([]);
  const [target, setTarget] = useState<HousePoint | null>(null);
  const [hover, setHover] = useState<HousePoint | null>(null);
  const [moving, setMoving] = useState(false);
  const [speed, setSpeed] = useState(1.4);
  const [message, setMessage] = useState("拖动查看完整户型，点击空地或选择房间开始漫游。");
  const sequence = useRef(0);
  const currentPose = useRef(pose);
  const lastUpdate = useRef(0);
  const activeRoom = getRoomAt(pose.point);
  // 位姿刷新不能重新创建 Line 的点数组，否则步行过程中会反复重建并释放同一条路线几何。
  const routePoints = useMemo((): [number, number, number][] => path.map((point): [number, number, number] => [point[0], 0.05, point[1]]), [path]);

  const updatePose = useCallback((next: HousePose): void => {
    currentPose.current = next;
    const now = performance.now();
    // 寻路始终读最新站位，小地图和数值只需每 100 ms 刷新，减少高频 React 更新。
    if (now - lastUpdate.current >= 100) {
      lastUpdate.current = now;
      // 原地站立时保持对象引用，让 React 跳过整套家具和导航面板的无效重渲染。
      setPose((previous): HousePose => previous.point[0] === next.point[0] && previous.point[1] === next.point[1] && previous.yaw === next.yaw ? previous : next);
    }
  }, []);
  const arrive = useCallback((point: HousePoint): void => {
    setMoving(false);
    setPath([]);
    setMessage(`已到达${getRoomAt(point)?.name ?? "目标位置"}。拖动观察，点击地面继续移动。`);
  }, []);
  const stop = useCallback((): void => {
    setCommand({ id: ++sequence.current, type: "stop" });
    setMoving(false); setPath([]);
    setMessage("已停止移动，可以点选新的目的地。");
  }, []);
  const overview = (): void => {
    setMode("overview"); setMoving(false); setPath([]); setHover(null);
    setCommand({ id: ++sequence.current, type: "overview" });
    setMessage("户型总览：拖动旋转、滚轮缩放；点击空地进入室内。");
  };
  const navigate = (point: HousePoint, roomId?: string): void => {
    const route = findWalkPath(currentPose.current.point, point);
    if (!route) { setMessage("这里没有足够的通行空间，请选择地面空地或房间入口。"); return; }
    const room = HOUSE_ROOMS.find((item): boolean => item.id === roomId);
    setMode("walk"); setMoving(true); setTarget(point); setPath(route); setHover(null);
    setCommand({ id: ++sequence.current, type: "move", path: route, lookAt: room?.lookAt });
    setMessage(`正在前往${room?.name ?? getRoomAt(point)?.name ?? "目标位置"}，点击新的空地可改道。`);
  };
  const floorClick = (point: HousePoint, delta: number): void => {
    if (clickGuard.consumeClick(delta)) navigate(point);
  };
  const hoverFloor = useCallback((point: HousePoint | null): void => {
    setHover((previous): HousePoint | null => previous && point && Math.hypot(previous[0] - point[0], previous[1] - point[1]) < 0.08 ? previous : point);
  }, []);

  return <section className={styles.container} data-mode={mode} aria-label="Three.js 全局看房示例">
    <div className={styles.viewport}>
      <SceneCanvas camera={[11, 13, 13]} orbit={false} lighting={false} shadows>
        <color attach="background" args={["#101d2a"]} />
        <hemisphereLight args={["#f3f7ff", "#898577", 2.2]} />
        <directionalLight position={[-3, 10, 5]} color="#fff2d8" intensity={3} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={8} shadow-camera-bottom={-8} shadow-normalBias={0.035} />
        <HouseCamera mode={mode} command={command} speed={speed} clickGuard={clickGuard} onPose={updatePose} onArrive={arrive} onStop={stop} />
        <HouseModel mode={mode} onFloorClick={floorClick} onFloorHover={hoverFloor} />
        {target && <Destination point={target} moving={moving} />}
        {routePoints.length > 1 && <Line points={routePoints} color="#2d947d" lineWidth={2} dashed dashSize={0.13} gapSize={0.1} />}
        {hover && <mesh position={[hover[0], 0.042, hover[1]]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.12, 0.15, 32]} /><meshBasicMaterial color={isWalkable(hover) ? "#39b996" : "#e3955c"} side={DoubleSide} depthWrite={false} />
        </mesh>}
        {mode === "overview" && HOUSE_ROOMS.map((room) => <Html key={room.id} center position={[room.position[0], 0.6, room.position[1]]} zIndexRange={[10, 5]}>
          <button className={styles.roomMarker} type="button" aria-label={`进入${room.name}`} onClick={(): void => navigate(room.position, room.id)}>{room.name}<span>↗</span></button>
        </Html>)}
      </SceneCanvas>
    </div>
    <header className={styles.heading}><p>THREE.JS / INTERACTIVE HOME</p><h1>全局看房</h1><span>栖居 · 两居室演示公寓</span><div><b>80 m²</b><i />6 个空间<i />点击地面移动</div></header>
    <div className={styles.viewSwitch} role="group" aria-label="看房视角">
      <button type="button" aria-pressed={mode === "overview"} onClick={overview}>◈ 户型总览</button>
      <button type="button" aria-pressed={mode === "walk"} onClick={(): void => { if (mode !== "walk") navigate(currentPose.current.point); }}>◉ 室内漫游</button>
      {moving && <button className={styles.stop} type="button" onClick={stop}>停止移动 <kbd>Esc</kbd></button>}
    </div>
    <aside className={styles.panel} aria-label="看房导航">
      <div className={styles.panelTitle}><div><small>EXPLORE YOUR HOME</small><h2>空间导航</h2></div><button type="button" onClick={onReset}>重置</button></div>
      <HousePlan pose={pose} path={path} activeRoom={activeRoom?.id} onSelect={navigate} />
      <div className={styles.rooms}>{HOUSE_ROOMS.map((room) => <button type="button" key={room.id} aria-pressed={mode === "walk" && activeRoom?.id === room.id} onClick={(): void => navigate(room.position, room.id)}><span>{room.name}</span><small>{room.area} m²</small></button>)}</div>
      <label className={styles.speed}><span>步行速度<output>{speed.toFixed(1)} m/s</output></span><input aria-label="步行速度" type="range" min="0.6" max="2.2" step="0.1" value={speed} onChange={(event): void => setSpeed(event.currentTarget.valueAsNumber)} /></label>
      <p className={styles.status} role="status">{message}</p>
      <p className={styles.dataNote}>程序生成的演示户型，面积为示意值。</p>
    </aside>
    <div className={styles.location}><i /><div><small>{mode === "overview" ? "当前视角" : moving ? "正在步行" : "当前所在"}</small><strong>{mode === "overview" ? "全局户型" : activeRoom?.name ?? "室内"}</strong></div>{mode === "walk" && <span>X {pose.point[0].toFixed(1)} · Z {pose.point[1].toFixed(1)}</span>}</div>
    <footer className={styles.hint}>{mode === "overview" ? "拖动旋转 · 滚轮缩放 · 点击地面或房间进入" : "拖动观察 · 点击空地前往 · Esc 停止移动"}</footer>
  </section>;
}
