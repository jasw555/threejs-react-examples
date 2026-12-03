/** 参考 Three.js 的 webgl_shader 示例。 */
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

const VERTEX_SHADER = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** 用极角、噪声和时间控制光环的亮度与流动。 */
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

interface IShaderTheme {
  id: string;
  label: string;
  primary: string;
  secondary: string;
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

function ShaderDemo(): React.JSX.Element {
  const viewerRef = useRef<HTMLElement | null>(null);
  const materialRef = useRef<ShaderMaterial | null>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const [planeScale, setPlaneScale] = useState<[number, number]>([540, 360]);

  /** 材质保留这组 uniform 引用，后续只改各项的 value。 */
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

  /** 正交相机按像素设置视锥。把 2×2 平面缩放到容器宽高的一半即可铺满画布。 */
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

  useEffect(() => {
    const material = materialRef.current;
    if (!material) return;

    material.uniforms.uColorA.value.set(activeTheme.primary);
    material.uniforms.uColorB.value.set(activeTheme.secondary);
  }, [activeTheme]);

  useEffect(() => {
    const material = materialRef.current;
    if (material) {
      material.uniforms.uIntensity.value = intensity;
    }
  }, [intensity]);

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
        <color attach="background" args={["#030712"]} />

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
