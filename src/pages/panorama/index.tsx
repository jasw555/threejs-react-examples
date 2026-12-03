import { useCallback, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Billboard, Html, OrbitControls } from "@react-three/drei";
import { BackSide, TextureLoader, type Texture, type WebGLRenderer } from "three";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import {
  type IResettableControls,
  normalizeAzimuthalHeading,
  resetControls,
} from "@/three/controls";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";
import {
  configureTextureSampling,
  disposeTexture,
} from "@/three/texture";
import styles from "./index.module.scss";

const PANORAMA_IMAGE_BASE = import.meta.env.BASE_URL + "images/";

const PANORAMA_RADIUS = 20;

/** 让球体的 UV 接缝避开初始视线。 */
const PANORAMA_ROTATION_Y = Math.PI / 2;

const CAMERA_DISTANCE = 0.1;

const PANORAMA_TRANSITION_DURATION = 900;

const PANORAMA_SPHERE_SEGMENTS: [number, number] = [96, 64];

type TPanoramaId = "default" | "afternoon" | "night";

type TTextureState = "loading" | "switching" | "ready" | "fallback" | "error";

type TVector3Tuple = [number, number, number];

interface IPanoramaControlsApi extends IResettableControls {
  getAzimuthalAngle: () => number;
}

interface IHotspotStyle extends React.CSSProperties {
  "--hotspot-accent": string;
}

interface IPanoramaOption {
  id: TPanoramaId;
  label: string;
  subtitle: string;
  description: string;
  url: string;
  accent: string;
}

interface IPanoramaOptionStyle extends React.CSSProperties {
  "--option-accent": string;
}

const DEFAULT_PANORAMA: IPanoramaOption = {
  id: "default",
  label: "默认全景",
  subtitle: "城市主视角",
  description: "白天的城市全景。",
  url: PANORAMA_IMAGE_BASE + "panorama-default.webp",
  accent: "#8cd6ff",
};

const PANORAMA_OPTIONS: readonly IPanoramaOption[] = [
  DEFAULT_PANORAMA,
  {
    id: "afternoon",
    label: "午后全景",
    subtitle: "阳光城市视角",
    description: "午后光线下的楼群和街道。",
    url: PANORAMA_IMAGE_BASE + "panorama-afternoon.webp",
    accent: "#ffd166",
  },
  {
    id: "night",
    label: "夜景全景",
    subtitle: "城市灯光视角",
    description: "入夜后的楼宇灯光和天际线。",
    url: PANORAMA_IMAGE_BASE + "panorama-night.webp",
    accent: "#b197fc",
  },
];

interface IPanoramaHotspot {
  id: string;
  label: string;
  description: string;
  /** 全景球内的世界坐标，单位与球半径相同。 */
  position: TVector3Tuple;
  accent: string;
}

const PANORAMA_HOTSPOTS: IPanoramaHotspot[] = [
  {
    id: "axis",
    label: "城市中轴",
    description: "从城市中轴向外展开的商务与公共空间。",
    position: [0.5, -1.8, -8.5],
    accent: "#63e6be",
  },
  {
    id: "business",
    label: "商务核心区",
    description: "高层建筑群与立体交通共同构成的城市天际线。",
    position: [-4.8, -0.9, -7.3],
    accent: "#74c0fc",
  },
  {
    id: "greenway",
    label: "生态廊道",
    description: "穿过建筑群的绿地、道路与慢行系统。",
    position: [4.9, -1.1, -7],
    accent: "#ffd166",
  },
];

const TEXTURE_STATE_LABELS: Record<
  TTextureState,
  { title: string; description: string }
> = {
  loading: { title: "正在加载", description: "准备全景纹理" },
  switching: { title: "切换中", description: "正在更换全景图" },
  ready: { title: "全景就绪", description: "拖动查看四周" },
  fallback: { title: "全景图加载失败", description: "在场景设置中重选图片" },
  error: { title: "切换失败", description: "保留当前全景图，请重试" },
};

function Panorama(): React.JSX.Element {
  const viewerRef = useRef<HTMLElement | null>(null);

  const controlsRef = useRef<IPanoramaControlsApi | null>(null);

  const rendererRef = useRef<WebGLRenderer | null>(null);

  const textureCacheRef = useRef<Map<TPanoramaId, Texture>>(new Map());

  const pendingTextureRef = useRef<Map<TPanoramaId, Promise<Texture>>>(
    new Map(),
  );

  const currentTextureRef = useRef<Texture | null>(null);
  const currentPanoramaIdRef = useRef<TPanoramaId>(DEFAULT_PANORAMA.id);

  const requestIdRef = useRef(0);

  const transitionFrameRef = useRef<number | null>(null);

  const mountedRef = useRef(true);

  // StrictMode 会重挂载 effect，旧请求可能在新一轮挂载后才返回。
  const lifecycleIdRef = useRef(0);

  const headingValueRef = useRef(0);

  // HTML 热点单独记录按下位置，以区分拖动和点击。
  const hotspotPointerRef = useRef<{ id: string; x: number; y: number } | null>(null);

  const [texture, setTexture] = useState<Texture | null>(null);

  const [previousTexture, setPreviousTexture] = useState<Texture | null>(null);

  const [transitionOpacity, setTransitionOpacity] = useState(1);

  const [activePanoramaId, setActivePanoramaId] = useState<TPanoramaId>(
    DEFAULT_PANORAMA.id,
  );

  const [textureState, setTextureState] = useState<TTextureState>("loading");

  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(
    null,
  );

  const [autoRotate, setAutoRotate] = useState(false);

  const [heading, setHeading] = useState(0);

  const [isFullscreen, setIsFullscreen] = useState(false);

  const [isSwitching, setIsSwitching] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);

  /** 三张全景图按场景 ID 缓存，同一张图片正在加载时复用它的 Promise。 */
  const loadPanoramaTexture = useCallback(
    (option: IPanoramaOption): Promise<Texture> => {
      const cachedTexture = textureCacheRef.current.get(option.id);
      if (cachedTexture) return Promise.resolve(cachedTexture);

      const pendingTexture = pendingTextureRef.current.get(option.id);
      if (pendingTexture) return pendingTexture;

      const lifecycleId = lifecycleIdRef.current;
      const texturePromise = new Promise<Texture>((resolve, reject) => {
        const loader = new TextureLoader();

        loader.load(
          option.url,
          (loadedTexture: Texture) => {
            if (!mountedRef.current || lifecycleId !== lifecycleIdRef.current) {
              disposeTexture(loadedTexture);
              reject(new Error("全景图组件已卸载"));
              return;
            }

            configureTextureSampling(loadedTexture, rendererRef.current, {
              maxAnisotropy: 4,
            });

            textureCacheRef.current.set(option.id, loadedTexture);
            resolve(loadedTexture);
          },
          undefined,
          () => reject(new Error("全景图纹理加载失败")),
        );
      });

      pendingTextureRef.current.set(option.id, texturePromise);

      // 仅清理这一次请求，旧回调可能晚于同一场景的新请求。
      void texturePromise.then(
        () => {
          if (pendingTextureRef.current.get(option.id) === texturePromise) {
            pendingTextureRef.current.delete(option.id);
          }
        },
        () => {
          if (pendingTextureRef.current.get(option.id) === texturePromise) {
            pendingTextureRef.current.delete(option.id);
          }
        },
      );

      return texturePromise;
    },
    [],
  );

  /** 纹理归场景缓存所有，切换时复用，退出页面时统一释放。 */
  useEffect(() => {
    lifecycleIdRef.current += 1;
    mountedRef.current = true;
    const textureCache = textureCacheRef.current;
    const pendingTextures = pendingTextureRef.current;

    return () => {
      mountedRef.current = false;
      lifecycleIdRef.current += 1;
      requestIdRef.current += 1;

      if (transitionFrameRef.current !== null) {
        cancelAnimationFrame(transitionFrameRef.current);
        transitionFrameRef.current = null;
      }

      textureCache.forEach((cachedTexture) => {
        disposeTexture(cachedTexture);
      });
      textureCache.clear();
      pendingTextures.clear();
      currentTextureRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const requestId = requestIdRef.current;

    void loadPanoramaTexture(DEFAULT_PANORAMA)
      .then((loadedTexture) => {
        if (
          cancelled ||
          !mountedRef.current ||
          requestId !== requestIdRef.current
        ) {
          return;
        }

        currentTextureRef.current = loadedTexture;
        currentPanoramaIdRef.current = DEFAULT_PANORAMA.id;
        setTexture(loadedTexture);
        setTextureState("ready");
      })
      .catch(() => {
        if (
          !cancelled &&
          mountedRef.current &&
          requestId === requestIdRef.current
        ) {
          setTextureState("fallback");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [loadPanoramaTexture]);

  useEffect(() => {
    const syncFullscreenState = (): void => {
      setIsFullscreen(document.fullscreenElement === viewerRef.current);
    };

    document.addEventListener("fullscreenchange", syncFullscreenState);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreenState);
    };
  }, []);

  const handleReset = useCallback((): void => {
    resetControls(controlsRef.current);

    setSelectedHotspotId(null);
    setAutoRotate(false);
    headingValueRef.current = 0;
    setHeading(0);
  }, [setAutoRotate]);

  /** 两层同心球交叉淡化，旧球在过渡结束后移除。 */
  const startTextureTransition = useCallback(
    (
      nextTexture: Texture,
      nextPanoramaId: TPanoramaId,
      requestId: number,
    ): void => {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      const outgoingTexture = currentTextureRef.current;

      currentTextureRef.current = nextTexture;
      currentPanoramaIdRef.current = nextPanoramaId;
      setTexture(nextTexture);
      setActivePanoramaId(nextPanoramaId);

      if (!outgoingTexture) {
        setPreviousTexture(null);
        setTransitionOpacity(1);
        setIsSwitching(false);
        setTextureState("ready");
        handleReset();
        return;
      }

      setPreviousTexture(outgoingTexture);
      setTransitionOpacity(0);

      const startedAt = performance.now();
      const duration = PANORAMA_TRANSITION_DURATION;

      const animateTransition = (timestamp: number): void => {
        if (!mountedRef.current || requestId !== requestIdRef.current) {
          transitionFrameRef.current = null;
          return;
        }

        const progress = Math.min(1, (timestamp - startedAt) / duration);
        const easedProgress = 1 - Math.pow(1 - progress, 3);
        setTransitionOpacity(easedProgress);

        if (progress < 1) {
          transitionFrameRef.current = requestAnimationFrame(animateTransition);
          return;
        }

        transitionFrameRef.current = null;
        setPreviousTexture(null);
        setTransitionOpacity(1);
        setIsSwitching(false);
        setTextureState("ready");

        handleReset();
      };

      transitionFrameRef.current = requestAnimationFrame(animateTransition);
    },
    [handleReset],
  );

  const handlePanoramaChange = useCallback(
    (nextPanoramaId: TPanoramaId): void => {
      // 首次加载失败时，当前选项也是重试入口。
      const retryingActivePanorama =
        nextPanoramaId === activePanoramaId &&
        currentTextureRef.current === null &&
        (textureState === "fallback" || textureState === "error");

      if (
        isSwitching ||
        (nextPanoramaId === activePanoramaId && !retryingActivePanorama)
      ) {
        return;
      }

      const nextOption =
        PANORAMA_OPTIONS.find((option) => option.id === nextPanoramaId) ??
        DEFAULT_PANORAMA;
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;

      if (transitionFrameRef.current !== null) {
        cancelAnimationFrame(transitionFrameRef.current);
        transitionFrameRef.current = null;
      }

      setPreviousTexture(null);
      setTransitionOpacity(1);
      setActivePanoramaId(nextPanoramaId);
      setIsSwitching(true);
      setTextureState("switching");
      handleReset();

      void loadPanoramaTexture(nextOption)
        .then((nextTexture) => {
          startTextureTransition(nextTexture, nextPanoramaId, requestId);
        })
        .catch(() => {
          if (!mountedRef.current || requestId !== requestIdRef.current) {
            return;
          }

          setActivePanoramaId(currentPanoramaIdRef.current);
          setIsSwitching(false);
          setPreviousTexture(null);
          setTransitionOpacity(1);
          setTextureState("error");
        });
    },
    [
      activePanoramaId,
      handleReset,
      isSwitching,
      loadPanoramaTexture,
      startTextureTransition,
      textureState,
    ],
  );

  const toggleFullscreen = useCallback(async (): Promise<void> => {
    const viewer = viewerRef.current;
    if (!viewer || !document.fullscreenEnabled) return;

    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }

      await viewer.requestFullscreen();
    } catch {
      // 浏览器拒绝全屏时保留普通视图。
      setIsFullscreen(false);
    }
  }, []);

  const selectedHotspot = PANORAMA_HOTSPOTS.find(
    (hotspot) => hotspot.id === selectedHotspotId,
  );
  const activePanorama =
    PANORAMA_OPTIONS.find((option) => option.id === activePanoramaId) ??
    DEFAULT_PANORAMA;
  const textureStatus = TEXTURE_STATE_LABELS[textureState];

  return (
    <section
      ref={viewerRef}
      className={styles.container}
      aria-label="城市全景浏览器"
    >
      <div className={styles.canvasLayer}>
        <Canvas events={createCanvasEvents}
          className={styles.canvas}
          camera={{
            position: [0, 0, CAMERA_DISTANCE],
            fov: 76,
            near: 0.001,
            far: PANORAMA_RADIUS * 2,
          }}
          dpr={DEFAULT_CANVAS_DPR}
          gl={DEFAULT_CANVAS_GL}
          fallback={
            <div className={styles.canvasFallback} role="alert">
              当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
            </div>
          }
          onCreated={({ gl }) => {
            rendererRef.current = gl;

            configureRenderer(gl);
          }}
          onPointerMissed={() => setSelectedHotspotId(null)}
        >
          <color attach="background" args={["#07111f"]} />

          {previousTexture ? (
            <mesh
              key={"outgoing-" + previousTexture.uuid}
              rotation={[0, PANORAMA_ROTATION_Y, 0]}
              frustumCulled={false}
              renderOrder={0}
            >
              <sphereGeometry
                args={[PANORAMA_RADIUS, ...PANORAMA_SPHERE_SEGMENTS]}
              />
              {/* 旧球先绘制且不写入深度，叠在上面的新球才能淡入。 */}
              <meshBasicMaterial
                map={previousTexture}
                color="#ffffff"
                side={BackSide}
                transparent
                opacity={1 - transitionOpacity}
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
          ) : null}

          <mesh
            key={"incoming-" + (texture?.uuid ?? "fallback")}
            rotation={[0, PANORAMA_ROTATION_Y, 0]}
            frustumCulled={false}
            renderOrder={1}
          >
            <sphereGeometry
              args={[PANORAMA_RADIUS, ...PANORAMA_SPHERE_SEGMENTS]}
            />

            {/* 材质首次绑定贴图时需要重新编译 USE_MAP 分支。 */}
            <meshBasicMaterial
              key={"incoming-material-" + (texture?.uuid ?? "fallback")}
              map={texture ?? undefined}
              color={texture ? "#ffffff" : "#172b43"}
              side={BackSide}
              transparent={previousTexture !== null}
              opacity={previousTexture ? transitionOpacity : 1}
              depthWrite={previousTexture === null}
              toneMapped={false}
            />
          </mesh>

          <OrbitControls
            ref={(instance) => {
              controlsRef.current = instance;
            }}
            makeDefault
            enabled={!isSwitching}
            enablePan={false}
            enableZoom={false}
            enableDamping
            dampingFactor={0.08}
            rotateSpeed={-0.32}
            autoRotate={autoRotate}
            autoRotateSpeed={0.35}
            minPolarAngle={Math.PI * 0.16}
            maxPolarAngle={Math.PI * 0.84}
            target={[0, 0, 0]}
            onStart={() => setAutoRotate(false)}
            onChange={() => {
              const controls = controlsRef.current;
              if (!controls) return;

              const nextHeading = normalizeAzimuthalHeading(
                controls.getAzimuthalAngle(),
              );

              if (nextHeading !== headingValueRef.current) {
                headingValueRef.current = nextHeading;
                setHeading(nextHeading);
              }
            }}
          />

          {PANORAMA_HOTSPOTS.map((hotspot) => {
            const active = hotspot.id === selectedHotspotId;
            const hotspotStyle: IHotspotStyle = {
              "--hotspot-accent": hotspot.accent,
            };

            return (
              <Billboard key={hotspot.id} position={hotspot.position} follow>
                <mesh
                  scale={active ? 1.15 : 1}
                  renderOrder={10}
                  onClick={(event) => {
                    event.stopPropagation();
                    // 相机拖动结束也可能命中热点，按指针位移过滤。
                    if (event.delta > 3 || isSwitching) return;
                    setSelectedHotspotId(hotspot.id);
                    setAutoRotate(false);
                  }}
                >
                  <ringGeometry args={[0.22, 0.31, 32]} />
                  <meshBasicMaterial
                    color={hotspot.accent}
                    transparent
                    opacity={active ? 0.95 : 0.65}
                    depthTest={false}
                    depthWrite={false}
                  />
                </mesh>

                <mesh
                  position={[0, 0, 0.02]}
                  renderOrder={11}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (event.delta > 3 || isSwitching) return;
                    setSelectedHotspotId(hotspot.id);
                    setAutoRotate(false);
                  }}
                >
                  <circleGeometry args={[0.12, 32]} />
                  <meshBasicMaterial
                    color={hotspot.accent}
                    transparent
                    opacity={0.95}
                    depthTest={false}
                    depthWrite={false}
                  />
                </mesh>

                <Html center distanceFactor={8} position={[0, 0.55, 0]}>
                  <button
                    type="button"
                    className={`${styles.hotspotButton} ${
                      active ? styles.hotspotButtonActive : ""
                    }`}
                    style={hotspotStyle}
                    aria-pressed={active}
                    disabled={isSwitching}
                    onPointerDown={(event): void => {
                      event.stopPropagation();
                      hotspotPointerRef.current = { id: hotspot.id, x: event.clientX, y: event.clientY };
                    }}
                    onPointerCancel={(): void => { hotspotPointerRef.current = null; }}
                    onClick={(event) => {
                      event.stopPropagation();
                      const start = hotspotPointerRef.current;
                      hotspotPointerRef.current = null;
                      // 键盘触发的 click 没有指针位移，detail 为 0。
                      if (event.detail > 0 && start?.id === hotspot.id && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
                      setSelectedHotspotId(hotspot.id);
                      setAutoRotate(false);
                    }}
                  >
                    <span className={styles.hotspotDot} aria-hidden="true" />
                    <span>{hotspot.label}</span>
                  </button>
                </Html>
              </Billboard>
            );
          })}
        </Canvas>

        <div className={styles.vignette} aria-hidden="true" />
      </div>

      <header className={styles.header}>
        <div className={styles.headingBlock}>
          <p className={styles.eyebrow}>IMMERSIVE CITY / 360° VIEW</p>
          <h1>城市全景漫游</h1>
          <p className={styles.subtitle}>
            拖动镜头探索城市空间，切换不同时段的全景图，感受同一座城市的不同表情。
          </p>
        </div>

        <div className={styles.headerActions}>
          <div
            className={styles.status}
            data-state={textureState}
            role="status"
            aria-live="polite"
          >
            <span className={styles.statusDot} aria-hidden="true" />
            <span>
              <strong>{textureStatus.title}</strong>
              <small>{textureStatus.description}</small>
            </span>
          </div>

          <button
            type="button"
            className={styles.settingsToggle}
            aria-expanded={settingsOpen}
            aria-controls="panorama-settings"
            onClick={() => setSettingsOpen((open) => !open)}
          >
            <span aria-hidden="true">⚙</span>
            <span>{settingsOpen ? "收起设置" : "全景设置"}</span>
          </button>
        </div>
      </header>

      {settingsOpen ? (
        <section
          id="panorama-settings"
          className={styles.settingsPanel}
          aria-label="全景图设置"
          aria-busy={isSwitching}
        >
          <div className={styles.settingsPanelHeader}>
            <div>
              <p className={styles.panelKicker}>SCENE SETTINGS</p>
              <h2>选择全景图</h2>
            </div>
            <span className={styles.settingsCount}>
              {PANORAMA_OPTIONS.length} SCENES
            </span>
          </div>

          <p className={styles.settingsDescription}>
            当前场景：{activePanorama.label}。{activePanorama.description}
            切换时会重置相机方位、热点选择和自动旋转状态。
          </p>

          <div className={styles.panoramaOptions}>
            {PANORAMA_OPTIONS.map((option) => {
              const active = option.id === activePanoramaId;
              const retryable =
                active &&
                texture === null &&
                (textureState === "fallback" || textureState === "error");
              const optionStyle: IPanoramaOptionStyle = {
                "--option-accent": option.accent,
              };

              return (
                <button
                  key={option.id}
                  type="button"
                  className={
                    styles.panoramaOption +
                    (active ? " " + styles.panoramaOptionActive : "")
                  }
                  style={optionStyle}
                  disabled={isSwitching || (active && !retryable)}
                  aria-pressed={active}
                  onClick={() => handlePanoramaChange(option.id)}
                >
                  <img
                    className={styles.panoramaOptionThumbnail}
                    src={option.url}
                    alt={option.label + "缩略图"}
                    loading="lazy"
                    decoding="async"
                  />
                  <span className={styles.panoramaOptionContent}>
                    <strong>{option.label}</strong>
                    <small>{option.subtitle}</small>
                  </span>
                  <span className={styles.panoramaOptionState}>
                    {retryable ? "重试" : active ? "当前" : "切换"}
                  </span>
                </button>
              );
            })}
          </div>

          <p className={styles.settingsNote}>
            {isSwitching
              ? "正在加载并平滑切换，请稍候…"
              : "切换后回到初始视角。"}
          </p>
        </section>
      ) : null}

      <aside className={styles.infoPanel} aria-live="polite">
        {selectedHotspot ? (
          <>
            <p className={styles.panelKicker}>SELECTED LOCATION</p>
            <h2>{selectedHotspot.label}</h2>
            <p>{selectedHotspot.description}</p>
          </>
        ) : (
          <>
            <p className={styles.panelKicker}>PANORAMA GUIDE</p>
            <h2>探索城市空间</h2>
            <p>拖动视角寻找画面中的彩色标记，点击后查看对应区域说明。</p>
          </>
        )}
        <span className={styles.headingReadout}>
          当前方位 <b>{heading.toString().padStart(3, "0")}°</b>
        </span>
      </aside>

      <div className={styles.toolbar} role="toolbar" aria-label="全景控制">
        <button
          type="button"
          className={styles.controlButton}
          onClick={handleReset}
          aria-label="重置全景视角"
        >
          <span aria-hidden="true">↺</span>
          <span>重置视角</span>
        </button>
        <button
          type="button"
          className={`${styles.controlButton} ${
            autoRotate ? styles.controlButtonActive : ""
          }`}
          onClick={() => setAutoRotate((current) => !current)}
          disabled={isSwitching}
          aria-pressed={autoRotate}
          aria-label={autoRotate ? "关闭自动旋转" : "开启自动旋转"}
        >
          <span aria-hidden="true">⟳</span>
          <span>{autoRotate ? "停止旋转" : "自动旋转"}</span>
        </button>
        <button
          type="button"
          className={styles.controlButton}
          onClick={() => void toggleFullscreen()}
          aria-label={isFullscreen ? "退出全屏" : "进入全屏"}
        >
          <span aria-hidden="true">{isFullscreen ? "⤢" : "⛶"}</span>
          <span>{isFullscreen ? "退出全屏" : "全屏浏览"}</span>
        </button>
      </div>
    </section>
  );
}

export default Panorama;
