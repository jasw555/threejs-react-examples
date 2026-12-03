/**
 * ShaderMaterial / GLSL 示例。
 *
 * 这个页面参考官方 webgl_shader 示例的思路，但使用项目自己的原创 GLSL 结构：
 * 顶点着色器负责把平面覆盖到视口，片元着色器根据 UV、时间和颜色 uniform 计算流动的
 * 能量纹理。它不依赖外部图片，方便直接观察 GPU 着色器和 React 状态之间的连接方式。
 *
 * 页面保持单文件结构；uniform 高频更新通过 ref 和 requestAnimationFrame 完成，颜色主题、
 * 速度和亮度等低频设置才进入 React state。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import {
  Color,
  type ShaderMaterial,
  type WebGLRenderer,
} from "three";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";
import styles from "./index.module.scss";

/**
 * 顶点着色器：把几何体的 UV 传给片元着色器，并使用 Three.js 内置相机矩阵完成裁剪空间变换。
 * 即使平面顶点位置固定，仍然需要 projectionMatrix 和 modelViewMatrix 才能适配 Canvas 相机。
 */
const VERTEX_SHADER = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * 片元着色器：用简单噪声、极坐标角度和时间构造流动的能量环。
 *
 * 这里没有直接复制官方 Monjori 代码，而是保留“uniform 驱动片元颜色”的教学重点，
 * 使用更短的函数方便逐行阅读。所有颜色计算最终都在 GPU 的每个像素上执行。
 */
const FRAGMENT_SHADER = `
  precision mediump float;

  varying vec2 vUv;
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uIntensity;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 cell = floor(p);
    vec2 local = fract(p);
    local = local * local * (3.0 - 2.0 * local);

    float bottom = mix(
      hash(cell),
      hash(cell + vec2(1.0, 0.0)),
      local.x
    );
    float top = mix(
      hash(cell + vec2(0.0, 1.0)),
      hash(cell + vec2(1.0, 1.0)),
      local.x
    );

    return mix(bottom, top, local.y);
  }

  void main() {
    vec2 centered = vUv - 0.5;
    centered.x *= 1.35;

    float radius = length(centered);
    float angle = atan(centered.y, centered.x);
    float flow = noise(centered * 5.0 + vec2(uTime * 0.16, -uTime * 0.11));
    float wave = sin(angle * 8.0 - uTime * 1.45 + flow * 4.0) * 0.5 + 0.5;

    float ringRadius = 0.24 + wave * 0.13;
    float ring = 1.0 - smoothstep(0.0, 0.075, abs(radius - ringRadius));
    float core = 1.0 - smoothstep(0.0, 0.46, radius);
    float edgeFade = 1.0 - smoothstep(0.24, 0.82, radius);

    vec3 color = mix(uColorA, uColorB, wave);
    float brightness = (0.28 + ring * 1.35 + core * 0.5) * edgeFade;
    color *= brightness * uIntensity;

    gl_FragColor = vec4(color, 1.0);
  }
`;

/** 一个可切换的 GLSL 颜色主题。 */
interface IShaderTheme {
  /** 主题稳定 ID。 */
  id: string;
  /** 面板按钮显示名称。 */
  label: string;
  /** 第一组渐变颜色。 */
  primary: string;
  /** 第二组渐变颜色。 */
  secondary: string;
  /** UI 强调色。 */
  accent: string;
}

const SHADER_THEMES: readonly IShaderTheme[] = [
  {
    id: "ocean",
    label: "深海",
    primary: "#0b7285",
    secondary: "#4263eb",
    accent: "#74c0fc",
  },
  {
    id: "solar",
    label: "日焰",
    primary: "#f08c46",
    secondary: "#e64980",
    accent: "#ffd166",
  },
  {
    id: "violet",
    label: "极光",
    primary: "#7048e8",
    secondary: "#12b886",
    accent: "#b197fc",
  },
];

/** ShaderMaterial 页面。 */
function ShaderDemo(): React.JSX.Element {
  const viewerRef = useRef<HTMLElement | null>(null);
  const materialRef = useRef<ShaderMaterial | null>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);
  // ResizeObserver 首次回调前的兜底尺寸；真实尺寸挂载后会立即覆盖它。
  const [planeScale, setPlaneScale] = useState<[number, number]>([540, 360]);

  /**
   * uniform 对象必须保持引用稳定。
   * 如果每次 React 重渲染都创建新对象，Three.js 可能重新初始化材质并丢失当前 uniform 状态。
   */
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColorA: { value: new Color(SHADER_THEMES[0].primary) },
      uColorB: { value: new Color(SHADER_THEMES[0].secondary) },
      uIntensity: { value: 1.15 },
    }),
    [],
  );

  const [themeId, setThemeId] = useState(SHADER_THEMES[0].id);
  const [speed, setSpeed] = useState(1);
  const [intensity, setIntensity] = useState(1.15);

  const activeTheme =
    SHADER_THEMES.find((theme) => theme.id === themeId) ?? SHADER_THEMES[0];

  /**
   * R3F 的正交相机默认使用 Canvas 的像素尺寸作为视锥范围。
   * PlaneGeometry 的原始尺寸是 2×2，因此把它缩放到容器宽高的一半，就能覆盖整个 Canvas，
   * 同时通过 ResizeObserver 适配导航栏、窗口缩放和移动端布局变化。
   */
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    const syncPlaneScale = (): void => {
      const { width, height } = viewer.getBoundingClientRect();
      setPlaneScale([
        Math.max(1, width / 2),
        Math.max(1, height / 2),
      ]);
    };

    syncPlaneScale();
    const observer = new ResizeObserver(syncPlaneScale);
    observer.observe(viewer);

    return () => observer.disconnect();
  }, []);

  /**
   * 时间 uniform 每帧变化，但不需要 React state。
   * ShaderMaterial 会在后续渲染时读取 uniforms.uTime.value，直接得到最新时间。
   * 累加「本帧时长 × 速度」而非「浏览器运行时间 × 速度」，调速时才不会瞬间跳到
   * 另一动画相位；速度为 0 时停留在当前画面。从后台恢复时最多推进 50 毫秒。
   */
  useEffect(() => {
    let frameId: number | null = null;
    let previousTime = performance.now();

    const animate = (time: number): void => {
      const delta = Math.min(0.05, Math.max(0, (time - previousTime) / 1000));
      previousTime = time;
      const material = materialRef.current;
      if (material) {
        material.uniforms.uTime.value += delta * speed;
      }
      frameId = window.requestAnimationFrame(animate);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, [speed]);

  /** 主题切换只修改已有 Color 对象，避免替换 uniform 容器。 */
  useEffect(() => {
    const material = materialRef.current;
    if (!material) return;

    material.uniforms.uColorA.value.set(activeTheme.primary);
    material.uniforms.uColorB.value.set(activeTheme.secondary);
  }, [activeTheme]);

  /** 亮度属于 fragment shader 的 uniform，修改 value 即可实时生效。 */
  useEffect(() => {
    const material = materialRef.current;
    if (material) {
      material.uniforms.uIntensity.value = intensity;
    }
  }, [intensity]);

  /** 恢复主题、速度和亮度，不需要重建 ShaderMaterial。 */
  const handleReset = useCallback((): void => {
    setThemeId(SHADER_THEMES[0].id);
    setSpeed(1);
    setIntensity(1.15);
  }, []);

  return (
    <section
      ref={viewerRef}
      className={styles.container}
      aria-label="Three.js ShaderMaterial 示例"
    >
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        orthographic
        camera={{
          // 正交相机让平面覆盖稳定的裁剪空间，纹理的每个像素都由片元着色器计算。
          position: [0, 0, 1],
          zoom: 1,
          near: 0.01,
          far: 10,
        }}
        dpr={DEFAULT_CANVAS_DPR}
        gl={DEFAULT_CANVAS_GL}
        onCreated={({ gl }) => {
          rendererRef.current = gl;
          configureRenderer(gl);
        }}
        fallback={
          <div className={styles.canvasFallback} role="alert">
            当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
          </div>
        }
      >
        {/* 背景颜色只作为平面边缘的兜底；平面本身覆盖主要视口。 */}
        <color attach="background" args={["#030712"]} />

        {/*
         * 2×2 平面覆盖正交相机的默认视锥范围。
         * shaderMaterial 不需要灯光，因为颜色完全由片元着色器计算。
         */}
        <mesh frustumCulled={false} scale={[planeScale[0], planeScale[1], 1]}>
          <planeGeometry args={[2, 2]} />
          <shaderMaterial
            ref={materialRef}
            uniforms={uniforms}
            vertexShader={VERTEX_SHADER}
            fragmentShader={FRAGMENT_SHADER}
            depthTest={false}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </Canvas>

      <div className={styles.overlay}>
        <section className={styles.heroPanel}>
          <p className={styles.eyebrow}>GPU PROGRAMMING / 07</p>
          <h1>着色器实验室</h1>
          <p className={styles.description}>
            片元着色器会为每一个像素计算颜色。切换主题、速度和亮度，观察 uniform 如何实时影响 GPU 输出。
          </p>
          <div className={styles.tags}>
            <span>ShaderMaterial</span>
            <span>GLSL</span>
            <span>Uniform</span>
          </div>
        </section>

        <aside className={styles.controlPanel} aria-label="Shader 参数设置">
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.panelKicker}>SHADER UNIFORMS</p>
              <h2>实时参数</h2>
            </div>
            <button type="button" onClick={handleReset} className={styles.resetButton}>
              ↺ 复位
            </button>
          </div>

          <div className={styles.themeSection}>
            <span className={styles.fieldLabel}>颜色主题</span>
            <div className={styles.themeList} role="group" aria-label="颜色主题">
              {SHADER_THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className={`${styles.themeButton} ${theme.id === activeTheme.id ? styles.themeButtonActive : ""}`}
                  style={{ "--theme-accent": theme.accent } as React.CSSProperties}
                  onClick={() => setThemeId(theme.id)}
                  aria-pressed={theme.id === activeTheme.id}
                >
                  <span className={styles.themeSwatch} />
                  {theme.label}
                </button>
              ))}
            </div>
          </div>

          <label className={styles.settingRow}>
            <span>
              <b>动画速度</b>
              <small>控制 uTime 增长速度</small>
            </span>
            <output>{speed.toFixed(2)}×</output>
            <input
              aria-label="动画速度"
              type="range"
              min="0"
              max="3"
              step="0.01"
              value={speed}
              onChange={(event) => setSpeed(event.currentTarget.valueAsNumber)}
            />
          </label>

          <label className={styles.settingRow}>
            <span>
              <b>发光亮度</b>
              <small>控制片元颜色最终乘数</small>
            </span>
            <output>{intensity.toFixed(2)}</output>
            <input
              aria-label="发光亮度"
              type="range"
              min="0.2"
              max="2.5"
              step="0.01"
              value={intensity}
              onChange={(event) => setIntensity(event.currentTarget.valueAsNumber)}
            />
          </label>

          <div className={styles.uniformList}>
            <div>
              <span>uTime</span>
              <strong>{speed === 0 ? "已暂停" : "运行中"}</strong>
            </div>
            <div>
              <span>uColorA</span>
              <strong>{activeTheme.primary}</strong>
            </div>
            <div>
              <span>uColorB</span>
              <strong>{activeTheme.secondary}</strong>
            </div>
          </div>
        </aside>

        <div className={styles.footerHint}>
          <span
            className={styles.statusDot}
            style={{ background: activeTheme.accent, color: activeTheme.accent }}
          />
          <span>CPU 更新 uniform · GPU 计算每个像素</span>
        </div>
      </div>
    </section>
  );
}

export default ShaderDemo;
