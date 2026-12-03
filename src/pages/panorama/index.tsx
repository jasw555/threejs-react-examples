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

/**
 * 城市全景图示例。
 *
 * 页面把全景球、热点、设置面板、纹理缓存和切换过渡集中在一个组件中：
 * React state 管理界面状态，ref 管理 Three.js 实例和高频动画状态，避免拖拽视角时
 * 让整个页面随每一帧重新渲染。
 */
/**
 * Vite 会把 public 目录当作静态资源根目录。
 * 使用 BASE_URL 拼接而不是写死绝对路径，可以兼容 base 为 `./` 的部署场景。
 */
/**
 * 全景图资源目录的公共前缀。
 * public/images 下的文件会被 Vite 直接映射到这个 URL；使用 BASE_URL 可以兼容根路径和子路径部署。
 */
const PANORAMA_IMAGE_BASE = import.meta.env.BASE_URL + "images/";

/**
 * 承载全景贴图的球体半径，单位是 Three.js 世界单位。
 * 相机位于球体中心附近，半径只影响可见绘制范围，不会产生真实的位移视差。
 */
const PANORAMA_RADIUS = 20;

/**
 * 全景球绕 Y 轴的初始旋转角度，单位是弧度。
 * Math.PI / 2 等于 90°，用于把 SphereGeometry 的 UV 接缝和图片中心调整到更自然的初始视线。
 */
const PANORAMA_ROTATION_Y = Math.PI / 2;

/**
 * 相机初始位置到世界原点的距离，单位是世界单位。
 * 取值远小于球体半径，既让相机稳定地位于球体内部，也不会产生可感知的位移视差。
 */
const CAMERA_DISTANCE = 0.1;

/**
 * 全景图交叉淡化时长，单位是毫秒。
 * 旧球体和新球体会在这段时间内同时渲染；时间越长越柔和，但双层绘制持续时间也越久。
 */
const PANORAMA_TRANSITION_DURATION = 900;

/**
 * 城市全景球的几何细分数，顺序是 [经向分段, 纬向分段]。
 * 96×64 能让热点附近的球面足够平滑，同时比更高细分减少顶点和变换成本。
 */
const PANORAMA_SPHERE_SEGMENTS: [number, number] = [96, 64];

/** 设置面板支持的场景 ID；ID 同时作为纹理缓存和异步请求的唯一键。 */
type TPanoramaId = "default" | "afternoon" | "night";

/** 全景纹理状态，决定顶部状态提示、按钮禁用和失败重试文案。 */
type TTextureState = "loading" | "switching" | "ready" | "fallback" | "error";

/** Three.js 三维坐标元组，数组顺序固定为 [x, y, z]，单位是世界单位。 */
type TVector3Tuple = [number, number, number];

/** Drei 的 OrbitControls 实例中，本页面需要用到的最小 API。 */
interface IPanoramaControlsApi extends IResettableControls {
  /** 返回当前水平旋转角，单位是弧度，用于换算界面上的方位角。 */
  getAzimuthalAngle: () => number;
}

/** CSSProperties 默认不包含自定义属性，这个接口让热点颜色仍保持严格类型。 */
interface IHotspotStyle extends React.CSSProperties {
  /** 由热点数据注入 CSS，用于按钮边框、文字和光晕颜色。 */
  "--hotspot-accent": string;
}

/** 设置面板中每一张可选全景图的描述信息。 */
interface IPanoramaOption {
  /** 场景的稳定 ID，用于状态、缓存和切换请求匹配。 */
  id: TPanoramaId;
  /** 面板和当前场景标题中的主名称。 */
  label: string;
  /** 面板按钮中的短副标题。 */
  subtitle: string;
  /** 当前场景的详细说明文字。 */
  description: string;
  /** 浏览器可以请求到的全景图片地址。 */
  url: string;
  /** 当前场景的强调色，同时用于设置按钮和状态视觉。 */
  accent: string;
}

/** CSSProperties 默认不认识自定义变量，用这个接口给选项强调色提供类型。 */
interface IPanoramaOptionStyle extends React.CSSProperties {
  /** 设置面板选项使用的 CSS 自定义颜色变量。 */
  "--option-accent": string;
}

/**
 * 默认场景单独声明，既作为初始值，也作为异常情况下的安全回退。
 * 图片文件位于 public/images，浏览器访问时不需要携带 public 这一层目录。
 */
const DEFAULT_PANORAMA: IPanoramaOption = {
  id: "default",
  label: "默认全景",
  subtitle: "城市主视角",
  description: "适合第一次浏览的均衡城市全景视角。",
  url: PANORAMA_IMAGE_BASE + "panorama-default.webp",
  accent: "#8cd6ff",
};

/**
 * 全景图配置集中放在这里，设置面板会直接遍历这个列表生成按钮。
 * 后续如果需要增加场景，只需补充一个配置对象和对应的 public 图片文件。
 */
const PANORAMA_OPTIONS: readonly IPanoramaOption[] = [
  // 默认入口，作为首屏加载和加载失败后的安全回退场景。
  DEFAULT_PANORAMA,
  {
    // 午后场景使用暖黄色强调色，便于和设置面板中的当前项关联。
    id: "afternoon",
    label: "午后全景",
    subtitle: "阳光城市视角",
    description: "明亮通透的午后光线，适合观察建筑与道路层次。",
    url: PANORAMA_IMAGE_BASE + "panorama-afternoon.webp",
    accent: "#ffd166",
  },
  {
    // 夜景场景使用紫色强调色，突出和默认/午后场景的时段差异。
    id: "night",
    label: "夜景全景",
    subtitle: "城市灯光视角",
    description: "夜幕下的城市灯光与高楼轮廓，氛围更加沉浸。",
    url: PANORAMA_IMAGE_BASE + "panorama-night.webp",
    accent: "#b197fc",
  },
];

interface IPanoramaHotspot {
  /** 热点稳定 ID，用于选中态判断。 */
  id: string;
  /** 三维标签和信息面板显示的名称。 */
  label: string;
  /** 选中热点后显示的说明。 */
  description: string;
  /** 热点在全景球内部的世界坐标，单位是世界单位。 */
  position: TVector3Tuple;
  /** 热点圆环、圆点和文字的强调色。 */
  accent: string;
}

/**
 * 热点位置是“球体内部”的 Three.js 世界坐标，而不是图片像素坐标。
 * z 为负值表示初始镜头前方（相机默认朝向 -Z），所以这几个热点首次打开时就能看到。
 */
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
  /** 初始图片正在请求或解码。 */
  loading: { title: "正在加载", description: "准备全景纹理" },
  /** 目标图片已经准备好，正在执行两层球体的透明度过渡。 */
  switching: { title: "平滑切换中", description: "正在重置视角与场景" },
  /** 当前纹理已成功显示，用户可以拖拽浏览。 */
  ready: { title: "全景就绪", description: "可拖拽浏览城市视角" },
  /** 图片请求失败但仍保留占位球体，允许用户再次尝试。 */
  fallback: { title: "回退模式", description: "图片加载失败，显示占位球体" },
  /** 切换请求失败，保留上一张可用全景图。 */
  error: { title: "切换失败", description: "保留当前全景图，请重试" },
};

/**
 * 全景 Demo 集中在一个组件中，便于学习从资源加载到 Canvas 渲染的完整链路：
 * 1. 配置列表描述可选场景，effect 和 TextureLoader 负责加载 public 图片；
 * 2. Canvas 内直接声明反向球体、交叉淡化层、热点和 OrbitControls；
 * 3. 切换处理器负责异步竞态、视角重置、透明度动画和纹理缓存释放；
 * 4. Canvas 外的 DOM 覆盖层负责状态、设置面板、说明和操作按钮。
 */
function Panorama(): React.JSX.Element {
  // viewerRef 指向最外层容器，进入全屏时把整个“画布 + UI 覆盖层”一起放大。
  const viewerRef = useRef<HTMLElement | null>(null);

  // OrbitControls 通过 ref 暴露重置视角和读取水平旋转角度所需的方法。
  const controlsRef = useRef<IPanoramaControlsApi | null>(null);

  // 纹理加载完成时读取 WebGLRenderer 的硬件能力，给图片设置合适的各向异性过滤等级。
  const rendererRef = useRef<WebGLRenderer | null>(null);

  // 缓存已经加载过的纹理，来回切换时不需要再次请求和解码图片。
  const textureCacheRef = useRef<Map<TPanoramaId, Texture>>(new Map());

  // 正在加载的纹理也单独缓存，防止快速点击或 React 开发模式重复 effect 发起重复请求。
  const pendingTextureRef = useRef<Map<TPanoramaId, Promise<Texture>>>(
    new Map(),
  );

  // currentTextureRef 保存当前已经展示的纹理，避免异步回调读取到旧的 React state。
  const currentTextureRef = useRef<Texture | null>(null);
  const currentPanoramaIdRef = useRef<TPanoramaId>(DEFAULT_PANORAMA.id);

  // 每次切换生成新的请求编号；旧图片晚到时可以安全忽略，避免覆盖用户最后一次选择。
  const requestIdRef = useRef(0);

  // 交叉淡化由 requestAnimationFrame 驱动，切换或卸载时必须取消未完成的帧循环。
  const transitionFrameRef = useRef<number | null>(null);

  // 组件是否仍挂载；异步图片回调完成时用它阻止卸载后的 setState 和资源写入。
  const mountedRef = useRef(true);

  // StrictMode 会模拟 effect 重挂载；生命周期令牌用来区分旧周期的迟到请求。
  const lifecycleIdRef = useRef(0);

  // 只在方位整数值真正变化时更新 state，避免 OrbitControls 高频 change 事件造成无效重渲染。
  const headingValueRef = useRef(0);

  // Html 热点使用 DOM click，拿不到 R3F 的 delta；单独记录起点以排除标签上的拖动手势。
  const hotspotPointerRef = useRef<{ id: string; x: number; y: number } | null>(null);

  // 当前正在显示的新纹理；首次加载失败时可能暂时为 null。
  const [texture, setTexture] = useState<Texture | null>(null);

  // 切换动画中正在淡出的旧纹理；动画结束后会从渲染树和缓存策略中清理。
  const [previousTexture, setPreviousTexture] = useState<Texture | null>(null);

  // 新纹理的显示透明度，范围是 0～1，由 requestAnimationFrame 在切换期间更新。
  const [transitionOpacity, setTransitionOpacity] = useState(1);

  // activePanoramaId 同时驱动设置面板的选中态和当前场景名称。
  const [activePanoramaId, setActivePanoramaId] = useState<TPanoramaId>(
    DEFAULT_PANORAMA.id,
  );

  // 资源状态机的当前值，页面文案和按钮是否可重试都由它派生。
  const [textureState, setTextureState] = useState<TTextureState>("loading");

  // 当前选中的热点 ID；为 null 时信息面板显示通用浏览提示。
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(
    null,
  );

  // 是否让 OrbitControls 自动旋转；用户手动开始拖拽时会自动关闭。
  const [autoRotate, setAutoRotate] = useState(false);

  // 展示给用户的整数方位角，范围规范化为 0～359 度。
  const [heading, setHeading] = useState(0);

  // 全屏 API 的当前状态，用于切换按钮文案和图标。
  const [isFullscreen, setIsFullscreen] = useState(false);

  // 切换锁定状态；加载和淡化期间禁用重复点击，避免并发场景互相覆盖。
  const [isSwitching, setIsSwitching] = useState(false);

  // 设置面板是否展开；只影响 DOM 覆盖层，不会改变 Canvas 内的相机和纹理。
  const [settingsOpen, setSettingsOpen] = useState(false);

  /**
   * 统一配置 TextureLoader 返回的纹理。
   *
   * - 公共 configureTextureSampling 设置 sRGB、Mipmap 缩小过滤和各向异性过滤；
   * - 缓存纹理对象，后续切换可以直接复用。
   * @param option 要加载的场景配置，id 用于缓存，url 用于请求图片。
   * @returns 完成配置并写入缓存的 Three.js 纹理 Promise。
   */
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
            // 卸载后图片仍可能从浏览器缓存返回；此时直接释放，避免把孤儿纹理留在 GPU 中。
            if (!mountedRef.current || lifecycleId !== lifecycleIdRef.current) {
              disposeTexture(loadedTexture);
              reject(new Error("全景图组件已卸载"));
              return;
            }

            // 纹理采样和颜色空间由公共工具统一配置，页面只传入本场景的各向异性上限。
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

      // 成功或失败后都删除 pending 记录；下一次切换可以复用成功缓存或重新尝试失败请求。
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

  /**
   * 组件卸载时统一取消动画并释放缓存中的 GPU 纹理。
   * 如果只释放 React state 中当前纹理，之前切换过的纹理仍会占用显存。
   */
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

  /**
   * 首次进入页面只加载默认全景图。
   * cancelled 与 requestId 双重判断，分别覆盖 effect 清理和用户在初始加载期间切换场景的情况。
   */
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
    // OrbitControls.reset 会恢复首次渲染时保存的相机位置和 target。
    resetControls(controlsRef.current);

    // 全景图切换时，热点选中态、自动旋转和方位读数也必须一起回到初始状态。
    setSelectedHotspotId(null);
    setAutoRotate(false);
    headingValueRef.current = 0;
    setHeading(0);
  }, [setAutoRotate]);

  /**
   * 把新纹理叠加到旧纹理之上，并用缓出曲线完成约 900ms 的交叉淡化。
   *
   * 这里使用两个反向球体而不是直接替换 map：
   * 直接替换会让整张图片瞬间跳变；两个球体同时绘制，才能让旧场景淡出、新场景淡入。
   * @param nextTexture 即将显示的新纹理。
   * @param nextPanoramaId 新纹理对应的场景 ID。
   * @param requestId 本次切换的请求序号，用于忽略过期异步结果。
   */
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

      // 先更新 ref，再更新 state，保证本次以及下一次异步回调都知道谁是当前场景。
      currentTextureRef.current = nextTexture;
      currentPanoramaIdRef.current = nextPanoramaId;
      setTexture(nextTexture);
      setActivePanoramaId(nextPanoramaId);

      // 极端情况下没有旧纹理（例如默认图首次加载失败后重试），直接显示新纹理即可。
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

      /**
       * 每一帧只更新透明度，不改变相机或纹理对象。
       * cubic ease-out 让开头切换较快、结尾自然减速，视觉上比线性插值更顺滑。
       */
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

        // 动画完成后移除旧球体，避免长期保留两份几何体和透明材质。
        transitionFrameRef.current = null;
        setPreviousTexture(null);
        setTransitionOpacity(1);
        setIsSwitching(false);
        setTextureState("ready");

        // 再调用一次 reset，确保用户在图片加载等待期间的操作不会带入新场景。
        handleReset();
      };

      transitionFrameRef.current = requestAnimationFrame(animateTransition);
    },
    [handleReset],
  );

  /**
   * 设置面板的统一点击入口。
   * 点击后立即锁定控件、关闭自动旋转并重置视角；图片加载完成后才开始淡化动画。
   * @param nextPanoramaId 用户选择的目标场景 ID。
   */
  const handlePanoramaChange = useCallback(
    (nextPanoramaId: TPanoramaId): void => {
      // 默认图首次加载失败时允许点击当前项重试；正常情况下当前项仍然保持禁用。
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

      // 加载期间保留当前纹理，避免出现白屏；加载成功后再把旧纹理交给过渡层。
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

          // 加载失败时恢复旧场景的选中态，并给出明确的错误状态。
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
      // 全屏可能被浏览器策略拒绝；保持普通视图，不让 Promise rejection 污染控制台。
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
        {/*
         * Canvas 参数说明：dpr 限制设备像素比，gl 关闭透明背景并请求高性能 GPU；
         * camera 的 position 是 [x,y,z]，fov 单位是度，near/far 是可见深度范围；
         * dpr={[1,1.75]} 控制绘制分辨率，gl 的 antialias/alpha/powerPreference 控制渲染器能力；
         * fallback 只在 WebGL 创建失败时显示，不会影响纹理请求逻辑。
         */}
        <Canvas events={createCanvasEvents}
          className={styles.canvas}
          camera={{
            // 相机位于球体中心附近，z 为 CAMERA_DISTANCE，默认朝向 -Z。
            position: [0, 0, CAMERA_DISTANCE],
            // 76° 的视野让用户有较宽的沉浸感，同时避免极端广角的边缘拉伸。
            fov: 76,
            // 非常近的 near 保证相机在球体内部时不会裁剪掉内壁。
            near: 0.001,
            // far 取球体直径，确保反向球体的内壁始终在可见范围。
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

            // 公共 renderer 工具设置 sRGB 输出，和全景纹理的颜色空间保持一致。
            configureRenderer(gl);
          }}
          onPointerMissed={() => setSelectedHotspotId(null)}
        >
          {/* attach=background 把 args[0] 设置为 Three.js Scene.background 的深色兜底。 */}
          <color attach="background" args={["#07111f"]} />

          {/*
           * 普通球体的表面朝外，而观察者在球体内部，所以材质必须使用 BackSide 才会绘制内壁。
           * 相机放在中心后，球体就像一个包裹住观察者的巨大屏幕。
           *
           * 切换期间同时绘制两个相同大小的球体：
           * - outgoing 球体显示旧纹理，并逐渐降低透明度；
           * - incoming 球体显示新纹理，并逐渐提高透明度。
          * 两个材质都关闭 depthWrite，避免透明物体之间互相写入深度导致淡化被截断。
           */}
          {/* 旧球体的 key、rotation、frustumCulled 和 renderOrder 决定过渡层的方向、可见性和绘制顺序。 */}
          {previousTexture ? (
            <mesh
              key={"outgoing-" + previousTexture.uuid}
              rotation={[0, PANORAMA_ROTATION_Y, 0]}
              frustumCulled={false}
              renderOrder={0}
            >
              {/* args=[经向分段, 纬向分段]；分段越高越圆，但顶点和变换成本越高。 */}
              <sphereGeometry
                args={[PANORAMA_RADIUS, ...PANORAMA_SPHERE_SEGMENTS]}
              />
              {/*
               * map 是旧场景纹理；BackSide 绘制球体内壁；
               * transparent/opacity 控制交叉淡出；depthWrite=false 避免透明层截断；
               * toneMapped=false 让照片颜色不被光照色调映射二次改变。
               */}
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

          {/* 新球体沿用同一旋转；key 绑定纹理 UUID 以便纹理切换时重建对应材质。 */}
          <mesh
            key={"incoming-" + (texture?.uuid ?? "fallback")}
            rotation={[0, PANORAMA_ROTATION_Y, 0]}
            frustumCulled={false}
            renderOrder={1}
          >
            {/* 新球体与旧球体保持相同的 20 半径和 96×64 细分，避免切换时几何轮廓跳变。 */}
            <sphereGeometry
              args={[PANORAMA_RADIUS, ...PANORAMA_SPHERE_SEGMENTS]}
            />

            {/*
             * 首次渲染时 texture 还是 null，材质 shader 不会启用 USE_MAP；纹理加载完成后用 UUID
             * 作为 key 重建材质，确保 Three.js 编译出带 map 采样的 shader，而不是只更新一个未参与
             * 当前 shader 的属性。
             */}
            {/*
             * map/color 决定有图和占位两种显示模式；side、transparent、opacity、depthWrite
             * 共同决定球体内壁和交叉淡化；toneMapped=false 保持照片原色。
             */}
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

          {/*
           * OrbitControls 参数：禁止平移/缩放，只允许围绕球心旋转；
           * dampingFactor=0.08 控制惯性，rotateSpeed 为负值用于匹配全景图拖拽方向；
           * autoRotate/autoRotateSpeed 控制自动旋转，极角范围防止看到球体顶部或底部的异常区域；
           * target=[0,0,0] 让旋转中心保持在全景球中心，onChange 只更新整数方位读数。
           */}
          <OrbitControls
            ref={(instance) => {
              controlsRef.current = instance;
            }}
            makeDefault
            // 加载及交叉淡化期间冻结拖拽和阻尼，避免用户转头后又被结束回调突然拉回初始角度。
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

              // 将弧度转换成 0~359°，用于界面上的简易视角指示器。
              const nextHeading = normalizeAzimuthalHeading(
                controls.getAzimuthalAngle(),
              );

              // 只有显示值变化时才触发 React 更新，拖拽过程中可以显著减少无效渲染。
              if (nextHeading !== headingValueRef.current) {
                headingValueRef.current = nextHeading;
                setHeading(nextHeading);
              }
            }}
          />

          {/*
           * 不再拆出独立 Hotspot 组件：每个热点直接在同一个 Canvas JSX 中声明。
           * Billboard 让标记始终面向镜头，Html 则把可访问的按钮叠加在三维坐标上。
           */}
          {PANORAMA_HOTSPOTS.map((hotspot) => {
            const active = hotspot.id === selectedHotspotId;
            const hotspotStyle: IHotspotStyle = {
              "--hotspot-accent": hotspot.accent,
            };

            // position 是球内世界坐标，follow=true 让标签始终面向相机。
            return (
              <Billboard key={hotspot.id} position={hotspot.position} follow>
                {/* active 时放大 15%，renderOrder=10 让环形标记位于全景球之上。 */}
                <mesh
                  scale={active ? 1.15 : 1}
                  renderOrder={10}
                  onClick={(event) => {
                    event.stopPropagation();
                    // R3F 会在拖动后仍命中热点时派发 click；仅把短距离操作视为选择。
                    if (event.delta > 3 || isSwitching) return;
                    setSelectedHotspotId(hotspot.id);
                    setAutoRotate(false);
                  }}
                >
                  {/* ringGeometry 参数依次是内半径、外半径、分段数，单位是世界单位。 */}
                  <ringGeometry args={[0.22, 0.31, 32]} />
                  {/* ring 的颜色来自热点配置；transparent 开启混合，opacity 随选中态变化。 */}
                  <meshBasicMaterial
                    color={hotspot.accent}
                    transparent
                    opacity={active ? 0.95 : 0.65}
                    depthTest={false}
                    depthWrite={false}
                  />
                </mesh>

                {/* 圆心沿局部 Z 轴偏移 0.02，避免和 ring 共面时发生深度闪烁。 */}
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
                  {/* circleGeometry 参数是半径和分段数，分段数越高圆形越平滑。 */}
                  <circleGeometry args={[0.12, 32]} />
                  <meshBasicMaterial
                    color={hotspot.accent}
                    transparent
                    opacity={0.95}
                    depthTest={false}
                    depthWrite={false}
                  />
                </mesh>

                {/* distanceFactor 控制 HTML 标签随镜头距离的缩放，position 把文字放在圆点上方。 */}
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
                      // 键盘生成 detail=0 的 click，必须保留 Enter/Space 的无障碍入口。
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

        {/* 暗角只负责提升文字对比度，不参与 Three.js 渲染，也不会拦截拖拽事件。 */}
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

          {/* 设置按钮只控制面板显隐，不会影响 Canvas 内部的相机状态。 */}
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

      {/*
       * 设置面板保持在同一个页面组件内，选项由 PANORAMA_OPTIONS 数据驱动。
       * 每个按钮都展示缩略图、场景名称和说明，点击后进入统一的异步切换流程。
       */}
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
              : "每次切换都会回到初始视角，保证不同全景图的浏览起点一致。"}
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
