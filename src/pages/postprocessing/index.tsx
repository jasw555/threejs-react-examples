/** 参考 Three.js 的 webgl_postprocessing_unreal_bloom。 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  Bloom,
  EffectComposer,
  Vignette,
} from "@react-three/postprocessing";
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  type Group,
  type WebGLRenderer,
} from "three";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";
import styles from "./index.module.scss";

interface IPostprocessingSettings {
  threshold: number;
  intensity: number;
  radius: number;
  exposure: number;
}

interface IParticleData {
  position: [number, number, number];
  size: number;
  color: string;
}

const INITIAL_SETTINGS: IPostprocessingSettings = {
  threshold: 0.12,
  intensity: 1.35,
  radius: 0.72,
  exposure: 1.08,
};

const PARTICLES: readonly IParticleData[] = Array.from(
  { length: 42 },
  (_, index): IParticleData => {
    const angle = index * 2.399963;
    const radius = 2.35 + (index % 7) * 0.3;
    const height = ((index * 17) % 23) / 23 - 0.5;

    return {
      position: [
        Math.cos(angle) * radius,
        height * 2.8 + 0.4,
        Math.sin(angle) * radius,
      ],
      size: 0.025 + (index % 4) * 0.012,
      color: index % 3 === 0 ? "#ffd166" : "#7ce8ff",
    };
  },
);

function Postprocessing(): React.JSX.Element {
  const coreRef = useRef<Group | null>(null);
  const ringRef = useRef<Group | null>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);

  const [settings, setSettings] = useState<IPostprocessingSettings>(
    INITIAL_SETTINGS,
  );

  useEffect(() => {
    let frameId: number | null = null;
    let previousTime = performance.now();

    const animate = (time: number): void => {
      const delta = Math.min(0.05, Math.max(0, (time - previousTime) / 1000));
      previousTime = time;

      if (coreRef.current) {
        coreRef.current.rotation.y += delta * 0.7;
        coreRef.current.rotation.x += delta * 0.18;
      }

      if (ringRef.current) {
        ringRef.current.rotation.z -= delta * 0.42;
        ringRef.current.rotation.y += delta * 0.24;
      }

      frameId = window.requestAnimationFrame(animate);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, []);

  /** 曝光作用于整个 renderer。 */
  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.toneMappingExposure = settings.exposure;
    }
  }, [settings.exposure]);

  const handleReset = useCallback((): void => {
    setSettings(INITIAL_SETTINGS);
  }, []);

  /** 在事件回调中读取数值，状态更新执行时 currentTarget 可能已清空。 */
  const updateSetting = (key: keyof IPostprocessingSettings, value: number): void => {
    setSettings((current): IPostprocessingSettings => ({ ...current, [key]: value }));
  };

  return (
    <section className={styles.container} aria-label="Three.js 后处理示例">
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        camera={{
          position: [0, 1.5, 8.2],
          fov: 44,
          near: 0.1,
          far: 100,
        }}
        dpr={DEFAULT_CANVAS_DPR}
        gl={DEFAULT_CANVAS_GL}
        shadows="percentage"
        onCreated={({ gl }) => {
          rendererRef.current = gl;
          configureRenderer(gl);

          gl.toneMapping = ACESFilmicToneMapping;
          gl.toneMappingExposure = INITIAL_SETTINGS.exposure;
        }}
        fallback={
          <div className={styles.canvasFallback} role="alert">
            当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
          </div>
        }
      >
        <color attach="background" args={["#050b18"]} />

        <ambientLight intensity={0.32} color="#6b8bb3" />
        <pointLight position={[0, 1.2, 1.8]} intensity={18} distance={8} color="#73e8ff" />
        <pointLight position={[2.8, 2.4, -1.5]} intensity={10} distance={7} color="#ffb86b" />

        <group ref={coreRef} position={[0, 0.7, 0]}>
          <mesh castShadow>
            <icosahedronGeometry args={[1.05, 3]} />
            <meshStandardMaterial
              color="#102d49"
              emissive="#48dcff"
              emissiveIntensity={4.8}
              metalness={0.42}
              roughness={0.2}
            />
          </mesh>

          <mesh scale={1.34}>
            <sphereGeometry args={[1, 32, 20]} />
            <meshBasicMaterial
              color="#66eaff"
              transparent
              opacity={0.08}
              depthWrite={false}
              blending={AdditiveBlending}
            />
          </mesh>
        </group>

        <group ref={ringRef} position={[0, 0.7, 0]} rotation={[0.35, 0.2, -0.25]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.55, 0.035, 12, 96]} />
            <meshStandardMaterial
              color="#ffd166"
              emissive="#ff9f43"
              emissiveIntensity={3.8}
              metalness={0.2}
              roughness={0.28}
            />
          </mesh>
          <mesh rotation={[0.2, Math.PI / 2, 0.85]}>
            <torusGeometry args={[1.86, 0.025, 10, 96]} />
            <meshStandardMaterial
              color="#7ce8ff"
              emissive="#3dc7ff"
              emissiveIntensity={3.2}
              metalness={0.18}
              roughness={0.3}
            />
          </mesh>
        </group>

        {PARTICLES.map((particle, index) => (
          <mesh key={index} position={particle.position}>
            <sphereGeometry args={[particle.size, 8, 6]} />
            <meshBasicMaterial
              color={particle.color}
              toneMapped={false}
              transparent
              opacity={0.76}
            />
          </mesh>
        ))}

        <gridHelper
          args={[14, 28, "#183956", "#0d2035"]}
          position={[0, -1.35, 0]}
        />

        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.08}
          minDistance={4.5}
          maxDistance={13}
          maxPolarAngle={Math.PI * 0.82}
          target={[0, 0.35, 0]}
        />

        {/* 先用 Bloom 扩散亮部，再用 Vignette 压暗边缘。 */}
        <EffectComposer multisampling={4} resolutionScale={0.85}>
          <Bloom
            mipmapBlur
            luminanceThreshold={settings.threshold}
            intensity={settings.intensity}
            radius={settings.radius}
            luminanceSmoothing={0.72}
          />
          <Vignette eskil={false} offset={0.24} darkness={0.62} />
        </EffectComposer>
      </Canvas>

      <div className={styles.overlay}>
        <section className={styles.heroPanel}>
          <p className={styles.eyebrow}>RENDER PIPELINE / 04</p>
          <h1>后处理效果</h1>
          <p className={styles.description}>
            观察场景先渲染、再经过 Bloom 和暗角处理的完整链路。
            拖拽镜头可以从不同角度比较发光区域的扩散效果。
          </p>
          <div className={styles.tags}>
            <span>EffectComposer</span>
            <span>Bloom</span>
            <span>Tone Mapping</span>
          </div>
        </section>

        <aside className={styles.controlPanel} aria-label="后处理参数设置">
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.panelKicker}>POSTPROCESSING</p>
              <h2>调整渲染链路</h2>
            </div>
            <button type="button" onClick={handleReset} className={styles.resetButton}>
              ↺ 恢复
            </button>
          </div>

          <label className={styles.settingRow}>
            <span>
              <b>Bloom 阈值</b>
              <small>超过此亮度的像素才会发光</small>
            </span>
            <output>{settings.threshold.toFixed(2)}</output>
            <input
              aria-label="Bloom 阈值"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.threshold}
              onChange={(event): void => updateSetting("threshold", event.currentTarget.valueAsNumber)}
            />
          </label>

          <label className={styles.settingRow}>
            <span>
              <b>光晕强度</b>
              <small>控制亮部叠加到原画面的程度</small>
            </span>
            <output>{settings.intensity.toFixed(2)}</output>
            <input
              aria-label="光晕强度"
              type="range"
              min="0"
              max="3"
              step="0.01"
              value={settings.intensity}
              onChange={(event): void => updateSetting("intensity", event.currentTarget.valueAsNumber)}
            />
          </label>

          <label className={styles.settingRow}>
            <span>
              <b>扩散半径</b>
              <small>控制光晕边缘的柔和程度</small>
            </span>
            <output>{settings.radius.toFixed(2)}</output>
            <input
              aria-label="扩散半径"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={settings.radius}
              onChange={(event): void => updateSetting("radius", event.currentTarget.valueAsNumber)}
            />
          </label>

          <label className={styles.settingRow}>
            <span>
              <b>曝光</b>
              <small>调整 ACES 色调映射后的整体亮度</small>
            </span>
            <output>{settings.exposure.toFixed(2)}</output>
            <input
              aria-label="曝光"
              type="range"
              min="0.4"
              max="2"
              step="0.01"
              value={settings.exposure}
              onChange={(event): void => updateSetting("exposure", event.currentTarget.valueAsNumber)}
            />
          </label>
        </aside>

        <div className={styles.footerHint}>
          <span className={styles.statusDot} />
          <span>场景渲染 → 亮部提取 → 模糊扩散 → 边缘暗角</span>
        </div>
      </div>
    </section>
  );
}

export default Postprocessing;
