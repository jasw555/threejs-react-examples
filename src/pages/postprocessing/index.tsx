/**
 * Three.js 后处理示例。
 *
 * 这个页面参考官方 webgl_postprocessing_unreal_bloom 示例，重点展示“场景渲染”和
 * “后处理渲染”之间的关系：Canvas 先渲染发光核心，再由 EffectComposer 依次执行 Bloom
 * 和 Vignette，最后把处理后的结果输出到屏幕。
 *
 * 页面仍然保持单文件结构。动画使用 requestAnimationFrame 直接修改 Three.js ref，
 * 避免每一帧触发 React state 更新；右侧设置面板只管理真正需要改变的后处理参数。
 */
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

/** 后处理控制面板的状态；数值范围和 input 的 min/max 保持一致。 */
interface IPostprocessingSettings {
  /** 只有亮度超过这个值的像素才会明显参与 Bloom。 */
  threshold: number;
  /** Bloom 光晕叠加到原画面的强度。 */
  intensity: number;
  /** Bloom 模糊半径；数值越大，光晕扩散得越宽。 */
  radius: number;
  /** ACESFilmicToneMapping 的曝光强度。 */
  exposure: number;
}

/** 页面上的粒子只作为发光核心的空间参照，不参与业务交互。 */
interface IParticleData {
  /** 粒子的世界坐标，数组顺序是 [x, y, z]。 */
  position: [number, number, number];
  /** 粒子的显示尺寸。 */
  size: number;
  /** 粒子颜色；使用高亮颜色增强 Bloom 的可见轮廓。 */
  color: string;
}

const INITIAL_SETTINGS: IPostprocessingSettings = {
  // 较低阈值可以让环带和外围粒子都产生可见光晕。
  threshold: 0.12,
  // 适中的叠加强度，避免首次进入页面时亮部完全溢出。
  intensity: 1.35,
  // Bloom 模糊半径使用中高值，方便观察扩散范围的变化。
  radius: 0.72,
  // ACES 色调映射的初始曝光；和核心的 emissive 强度配套。
  exposure: 1.08,
};

/**
 * 用确定性公式生成外围粒子，避免在组件渲染时调用 Math.random 导致每次重渲染位置变化。
 * 粒子数量保持较少，页面重点仍然是后处理链路，而不是粒子系统本身。
 */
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

/** 后处理示例页面。 */
function Postprocessing(): React.JSX.Element {
  // ref 直接指向 Three.js Group，用于高频旋转；旋转过程不需要 React 参与。
  const coreRef = useRef<Group | null>(null);
  const ringRef = useRef<Group | null>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);

  const [settings, setSettings] = useState<IPostprocessingSettings>(
    INITIAL_SETTINGS,
  );

  /**
   * 用 requestAnimationFrame 驱动发光核心和环带旋转。
   * Three.js Canvas 默认会持续渲染，因此这里只修改对象属性，不额外调用 renderer.render。
   */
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

  /** 曝光属于 Renderer 参数，不是 Bloom 参数，因此单独同步到 renderer。 */
  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.toneMappingExposure = settings.exposure;
    }
  }, [settings.exposure]);

  /** 恢复一组容易观察到 Bloom 效果的默认参数。 */
  const handleReset = useCallback((): void => {
    setSettings(INITIAL_SETTINGS);
  }, []);

  /**
   * 事件处理阶段先提取数值，再把普通数字交给 React 的延迟状态更新。
   * SyntheticEvent.currentTarget 仅在当前处理器执行期间有效；把 event 放进 updater
   * 会在重渲染（尤其 StrictMode 重放）时读到 null，导致整页进入错误边界。
   */
  const updateSetting = (key: keyof IPostprocessingSettings, value: number): void => {
    setSettings((current): IPostprocessingSettings => ({ ...current, [key]: value }));
  };

  return (
    <section className={styles.container} aria-label="Three.js 后处理示例">
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        camera={{
          // 相机从正前方略高的位置观察核心，距离足够远可以容纳外围粒子。
          position: [0, 1.5, 8.2],
          // 透视相机视野角，单位是度。
          fov: 44,
          // 近裁剪面和远裁剪面，覆盖核心、粒子和地面网格。
          near: 0.1,
          far: 100,
        }}
        dpr={DEFAULT_CANVAS_DPR}
        gl={DEFAULT_CANVAS_GL}
        shadows="percentage"
        onCreated={({ gl }) => {
          rendererRef.current = gl;
          configureRenderer(gl);

          // ACESFilmicToneMapping 可以压缩过亮区域，让发光材质保留更自然的层次。
          gl.toneMapping = ACESFilmicToneMapping;
          gl.toneMappingExposure = INITIAL_SETTINGS.exposure;
        }}
        fallback={
          <div className={styles.canvasFallback} role="alert">
            当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
          </div>
        }
      >
        {/* 场景背景只负责提供对比，不参与 Bloom 的亮度筛选。 */}
        <color attach="background" args={["#050b18"]} />

        {/* 低强度环境光负责照亮非发光的金属环，点光源负责制造核心周围的局部亮部。 */}
        <ambientLight intensity={0.32} color="#6b8bb3" />
        <pointLight position={[0, 1.2, 1.8]} intensity={18} distance={8} color="#73e8ff" />
        <pointLight position={[2.8, 2.4, -1.5]} intensity={10} distance={7} color="#ffb86b" />

        {/* 发光核心：材质本身提供高亮像素，Bloom 再把这些像素扩散成光晕。 */}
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

          {/* 第二层透明球模拟能量外壳，增强 Bloom 的连续轮廓。 */}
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

        {/* 两个倾斜环带提供旋转参照，也让 Bloom 的扩散方向更容易观察。 */}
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

        {/* 外围粒子使用低成本 MeshBasicMaterial，数量固定，不抢占后处理示例的重点。 */}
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

        {/* 地面网格帮助观察核心的高度和相机环绕关系。 */}
        <gridHelper
          args={[14, 28, "#183956", "#0d2035"]}
          position={[0, -1.35, 0]}
        />

        {/* OrbitControls 只负责观察相机；后处理由 EffectComposer 接管最终输出。 */}
        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.08}
          minDistance={4.5}
          maxDistance={13}
          maxPolarAngle={Math.PI * 0.82}
          target={[0, 0.35, 0]}
        />

        {/*
         * EffectComposer 的执行顺序由子节点顺序决定：
         * 1. Canvas 先完成普通场景渲染；
         * 2. Bloom 提取亮部并进行多级模糊，再叠加回原画面；
         * 3. Vignette 最后压暗边缘，集中视觉注意力。
         */}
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
