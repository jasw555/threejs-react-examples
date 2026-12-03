/**
 * Rapier 物理交互示例。
 *
 * 这个页面参考官方 physics_rapier_basic 示例，使用项目已有的 @react-three/rapier
 * 将 Three.js 场景对象和 Rapier 刚体绑定起来。地面是 fixed 刚体，方块和小球是 dynamic
 * 刚体，物理引擎负责重力、碰撞、摩擦和弹性，React 只负责声明初始结构和控制面板。
 *
 * 所有内容仍然保留在一个页面文件中；Physics 的 debug 开关可以直接显示碰撞体轮廓，
 * 方便把“可见网格”和“物理碰撞形状”对应起来。
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  BallCollider,
  CuboidCollider,
  Physics,
  RigidBody,
  type RapierRigidBody,
} from "@react-three/rapier";
import { type WebGLRenderer } from "three";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";
import styles from "./index.module.scss";

/** 重力滑块的下限；设为 0 可以观察没有竖直重力时的碰撞状态。 */
const MIN_GRAVITY = 0;
/** 重力滑块的上限；高于地球重力，便于快速观察下落和堆叠变化。 */
const MAX_GRAVITY = 18;
/** 默认使用地球表面附近的重力加速度，单位是世界单位/秒²。 */
const DEFAULT_GRAVITY = 9.81;

/** 动态方块的静态出生数据；重置物理世界时会从这些位置重新开始。 */
interface IBoxBodyData {
  /** 刚体初始位置，单位是物理世界单位。 */
  position: [number, number, number];
  /** 刚体初始旋转，单位是弧度。 */
  rotation: [number, number, number];
  /** 可见网格颜色，不影响碰撞形状。 */
  color: string;
}

/** 20 个动态方块构成不规则堆叠，另有 1 个黄色小球用于冲量交互。 */
const BOX_BODY_DATA: readonly IBoxBodyData[] = Array.from(
  { length: 20 },
  (_, index): IBoxBodyData => {
    const column = index % 5;
    const layer = Math.floor(index / 5);

    return {
      position: [
        (column - 2) * 1.08 + (layer % 2) * 0.18,
        0.65 + layer * 1.04,
        ((layer % 3) - 1) * 0.72,
      ],
      rotation: [
        (index % 3) * 0.08,
        (index % 4) * 0.12,
        ((index % 5) - 2) * 0.06,
      ],
      color: index % 2 === 0 ? "#63d5ff" : "#a78bfa",
    };
  },
);

/** Rapier 物理示例页面。 */
function PhysicsDemo(): React.JSX.Element {
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const impulseBodyRef = useRef<RapierRigidBody | null>(null);

  // 改变 simulationKey 会重新创建 Physics 子树，作为最可靠的“重置世界”方式。
  const [simulationKey, setSimulationKey] = useState(0);
  const [gravity, setGravity] = useState(DEFAULT_GRAVITY);
  const [paused, setPaused] = useState(false);
  const [debug, setDebug] = useState(false);
  const [collisionCount, setCollisionCount] = useState(0);

  /**
   * 给小球施加一个向上和向前的冲量。
   * applyImpulse 的第二个参数 true 表示立即唤醒休眠中的刚体。
   */
  const handleImpulse = useCallback((): void => {
    impulseBodyRef.current?.applyImpulse(
      { x: 1.4, y: 5.8, z: -2.2 },
      true,
    );
  }, []);

  /** 重新创建世界并清空碰撞计数；重力、暂停和 debug 选项保留。 */
  const handleReset = useCallback((): void => {
    setSimulationKey((current) => current + 1);
    setCollisionCount(0);
  }, []);

  const bodyCount = useMemo(() => BOX_BODY_DATA.length + 1, []);

  return (
    <section className={styles.container} aria-label="Three.js Rapier 物理示例">
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        // 使用 BasicShadowMap 避免 Three.js r185 对旧 PCFSoftShadowMap 的弃用提示，
        // 同时保留本 Demo 需要的阴影关系和较低的实时计算成本。
        shadows="basic"
        camera={{
          // 相机从斜上方观察堆叠物体，target 会放在物理场景的中部。
          position: [8.5, 6.6, 10.5],
          fov: 48,
          near: 0.1,
          far: 100,
        }}
        dpr={DEFAULT_CANVAS_DPR}
        gl={DEFAULT_CANVAS_GL}
        onCreated={({ gl }) => {
          rendererRef.current = gl;
          configureRenderer(gl);
          gl.shadowMap.enabled = true;
        }}
        fallback={
          <div className={styles.canvasFallback} role="alert">
            当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
          </div>
        }
      >
        <color attach="background" args={["#091321"]} />

        {/* HemisphereLight 提供柔和的上下方向颜色，DirectionalLight 负责投射阴影。 */}
        <hemisphereLight
          args={["#d7edff", "#172439", 1.7]}
        />
        <directionalLight
          castShadow
          position={[5, 10, 6]}
          intensity={3.4}
          color="#fff4df"
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-10}
          shadow-camera-right={10}
          shadow-camera-top={10}
          shadow-camera-bottom={-10}
        />

        {/*
         * Physics 是物理世界的上下文：
         * - gravity 控制世界重力向量；
         * - colliders=false 关闭自动碰撞体，下面为每个网格明确声明碰撞体；
         * - paused 可以暂停模拟但保留当前刚体位置；
         * - debug 显示 Rapier 实际使用的碰撞形状。
         */}
        <Physics
          key={simulationKey}
          gravity={[0, -gravity, 0]}
          colliders={false}
          paused={paused}
          debug={debug}
        >
          {/* 地面是质量为 0 的 fixed 刚体，只参与碰撞，不会被动态物体推动。 */}
          <RigidBody type="fixed" colliders={false} position={[0, -0.25, 0]}>
            <mesh receiveShadow>
              <boxGeometry args={[13, 0.5, 13]} />
              <meshStandardMaterial color="#172d45" roughness={0.78} metalness={0.08} />
            </mesh>
            <CuboidCollider args={[6.5, 0.25, 6.5]} />
          </RigidBody>

          {/* 三面不可见墙体限制物体飞出观察区域；可在 debug 模式下看到它们的碰撞框。 */}
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider args={[6.5, 3.5, 0.15]} position={[0, 3.25, -6.35]} />
            <CuboidCollider args={[0.15, 3.5, 6.5]} position={[-6.35, 3.25, 0]} />
            <CuboidCollider args={[0.15, 3.5, 6.5]} position={[6.35, 3.25, 0]} />
          </RigidBody>

          {BOX_BODY_DATA.map((body, index) => (
            <RigidBody
              key={`${simulationKey}-box-${index}`}
              colliders={false}
              position={body.position}
              rotation={body.rotation}
              restitution={0.28}
              friction={0.82}
              linearDamping={0.08}
              angularDamping={0.12}
            >
              <mesh castShadow>
                <boxGeometry args={[1, 1, 1]} />
                <meshStandardMaterial
                  color={body.color}
                  roughness={0.3}
                  metalness={0.18}
                />
              </mesh>
              <CuboidCollider args={[0.5, 0.5, 0.5]} />
            </RigidBody>
          ))}

          {/*
           * 小球单独保留 ref，点击它或右侧按钮都可以调用 Rapier 原生 applyImpulse。
           * BallCollider 的半径必须和可见 SphereGeometry 大致匹配，否则会出现穿透或悬空。
           */}
          <RigidBody
            ref={impulseBodyRef}
            colliders={false}
            position={[0, 6.8, 2.2]}
            restitution={0.78}
            friction={0.38}
            onCollisionEnter={() => setCollisionCount((current) => current + 1)}
          >
            <mesh castShadow onClick={(event: ThreeEvent<MouseEvent>): void => {
              event.stopPropagation();
              // 拖动镜头后指针仍落在球上时，R3F 也会产生 click；仅短距离点击施加冲量。
              if (event.delta <= 3) handleImpulse();
            }}>
              <sphereGeometry args={[0.48, 24, 16]} />
              <meshStandardMaterial
                color="#ffd166"
                emissive="#ff8c42"
                emissiveIntensity={1.6}
                roughness={0.2}
                metalness={0.08}
              />
            </mesh>
            <BallCollider args={[0.48]} />
          </RigidBody>
        </Physics>

        <gridHelper
          args={[14, 28, "#31506a", "#102b46"]}
          position={[0, 0.01, 0]}
        />

        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.08}
          minDistance={6}
          maxDistance={24}
          maxPolarAngle={Math.PI * 0.82}
          target={[0, 2.2, 0]}
        />
      </Canvas>

      <div className={styles.overlay}>
        <section className={styles.heroPanel}>
          <p className={styles.eyebrow}>SIMULATION / 06</p>
          <h1>物理世界</h1>
          <p className={styles.description}>
            让 Rapier 接管重力、碰撞、摩擦和弹性。点击黄色小球或按钮施加冲量，观察刚体之间的真实碰撞。
          </p>
          <div className={styles.tags}>
            <span>Rapier</span>
            <span>RigidBody</span>
            <span>Collider</span>
          </div>
        </section>

        <aside className={styles.controlPanel} aria-label="物理世界设置">
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.panelKicker}>RAPIER PHYSICS</p>
              <h2>物理控制台</h2>
            </div>
            <button type="button" onClick={handleReset} className={styles.resetButton}>
              ↺ 重置
            </button>
          </div>

          <label className={styles.settingRow}>
            <span>
              <b>重力强度</b>
              <small>世界重力向量为 [0, -g, 0]</small>
            </span>
            <output>{gravity.toFixed(2)}</output>
            <input
              aria-label="重力强度"
              type="range"
              min={MIN_GRAVITY}
              max={MAX_GRAVITY}
              step="0.01"
              value={gravity}
              onChange={(event) => setGravity(event.currentTarget.valueAsNumber)}
            />
          </label>

          <div className={styles.switchRow}>
            <label>
              <input
                type="checkbox"
                checked={paused}
                onChange={(event) => setPaused(event.currentTarget.checked)}
              />
              <span>暂停模拟</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={debug}
                onChange={(event) => setDebug(event.currentTarget.checked)}
              />
              <span>显示碰撞体</span>
            </label>
          </div>

          <button type="button" className={styles.impulseButton} onClick={handleImpulse}>
            ↗ 给小球施加冲量
          </button>

          <div className={styles.metrics}>
            <div>
              <span>动态刚体</span>
              <strong>{bodyCount}</strong>
            </div>
            <div>
              <span>碰撞次数</span>
              <strong>{collisionCount}</strong>
            </div>
            <div>
              <span>状态</span>
              <strong>{paused ? "暂停" : "运行"}</strong>
            </div>
          </div>

          <p className={styles.tip}>
            可见网格只是渲染对象，Collider 才是物理引擎真正参与计算的形状；开启调试后可以对照两者。
          </p>
        </aside>

        <div className={styles.footerHint}>
          <span className={styles.statusDot} />
          <span>拖拽旋转 · 滚轮缩放 · 点击小球施加冲量</span>
        </div>
      </div>
    </section>
  );
}

export default PhysicsDemo;
