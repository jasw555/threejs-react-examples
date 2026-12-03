/** 参考 Three.js 的 physics_rapier_basic。 */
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

const MIN_GRAVITY = 0;
const MAX_GRAVITY = 18;
const DEFAULT_GRAVITY = 9.81;

interface IBoxBodyData {
  position: [number, number, number];
  rotation: [number, number, number];
  color: string;
}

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

function PhysicsDemo(): React.JSX.Element {
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const impulseBodyRef = useRef<RapierRigidBody | null>(null);

  // 重建物理世界可恢复初始姿态，同时清掉速度和碰撞状态。
  const [simulationKey, setSimulationKey] = useState(0);
  const [gravity, setGravity] = useState(DEFAULT_GRAVITY);
  const [paused, setPaused] = useState(false);
  const [debug, setDebug] = useState(false);
  const [collisionCount, setCollisionCount] = useState(0);

  /** 第二个参数唤醒已休眠的刚体，使这次冲量立即生效。 */
  const handleImpulse = useCallback((): void => {
    impulseBodyRef.current?.applyImpulse(
      { x: 1.4, y: 5.8, z: -2.2 },
      true,
    );
  }, []);

  const handleReset = useCallback((): void => {
    setSimulationKey((current) => current + 1);
    setCollisionCount(0);
  }, []);

  const bodyCount = useMemo(() => BOX_BODY_DATA.length + 1, []);

  return (
    <section className={styles.container} aria-label="Three.js Rapier 物理示例">
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        shadows="basic"
        camera={{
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

        <Physics
          key={simulationKey}
          gravity={[0, -gravity, 0]}
          colliders={false}
          paused={paused}
          debug={debug}
        >
          <RigidBody type="fixed" colliders={false} position={[0, -0.25, 0]}>
            <mesh receiveShadow>
              <boxGeometry args={[13, 0.5, 13]} />
              <meshStandardMaterial color="#172d45" roughness={0.78} metalness={0.08} />
            </mesh>
            <CuboidCollider args={[6.5, 0.25, 6.5]} />
          </RigidBody>

          {/* 三面隐藏的碰撞墙限制运动范围，开启调试即可查看。 */}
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
              // 拖动相机后仍可能点中球，按位移排除这类点击。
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
            点击黄色小球给它一个冲量，观察方块如何倒下。也可以调整重力，再试一次。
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
