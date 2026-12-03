import { useCallback, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Billboard, Html, OrbitControls } from "@react-three/drei";
import {
  BackSide,
  ImageBitmapLoader,
  MathUtils,
  Texture,
  TextureLoader,
  type WebGLRenderer,
} from "three";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import {
  type IResettableControls,
  normalizeAzimuthalHeading,
  resetControls,
} from "@/three/controls";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";
import { configureTextureSampling, disposeTexture } from "@/three/texture";
import styles from "./index.module.scss";

const PANORAMA_IMAGE_BASE = `${import.meta.env.BASE_URL}images/vr-house/`;

/** 只编码中文文件名，保留部署路径中的斜杠。 */
function getRoomImageUrl(fileName: string): string {
  return PANORAMA_IMAGE_BASE + encodeURIComponent(fileName);
}

/** 按设备的最大纹理尺寸缩放，保持全景图 2∶1 的宽高比。 */
function getGpuPanoramaSize(renderer: WebGLRenderer | null): {
  width: number;
  height: number;
} {
  const maxTextureSize =
    renderer?.capabilities.maxTextureSize ?? GPU_PANORAMA_MAX_WIDTH;
  const width = Math.min(GPU_PANORAMA_MAX_WIDTH, maxTextureSize);
  const height = Math.min(
    GPU_PANORAMA_MAX_HEIGHT,
    Math.max(1, Math.round(width / 2)),
  );

  return { width, height };
}

function easeOutCubic(progress: number): number {
  return 1 - Math.pow(1 - progress, 3);
}

function easeInCubic(progress: number): number {
  return progress * progress * progress;
}

function updateDeepTransitionOverlay(
  overlay: HTMLDivElement | null,
  progress: number,
): void {
  if (!overlay) return;

  const safeProgress = Math.min(1, Math.max(0, progress));
  const coverPoint = PANORAMA_DEEP_TRANSITION_COVER_POINT;
  const coverProgress = Math.min(1, safeProgress / coverPoint);
  const revealProgress = Math.max(
    0,
    (safeProgress - coverPoint) / (1 - coverPoint),
  );

  const coverEase = easeInCubic(coverProgress);
  const revealEase = easeOutCubic(revealProgress);
  const overlayOpacity =
    safeProgress <= coverPoint
      ? coverEase * PANORAMA_DEEP_TRANSITION_MAX_OPACITY
      : (1 - revealEase) * PANORAMA_DEEP_TRANSITION_MAX_OPACITY;

  const depthAmount = safeProgress <= coverPoint ? coverEase : 1 - revealEase;
  const overlayScale = 1 + depthAmount * 0.12;
  const overlayBlur = depthAmount * 6;
  const ringScale = 1 + depthAmount * 0.8;
  const ringOpacity = overlayOpacity * 0.62;

  overlay.style.setProperty("--deep-opacity", overlayOpacity.toFixed(3));
  overlay.style.setProperty("--deep-scale", overlayScale.toFixed(4));
  overlay.style.setProperty("--deep-blur", `${overlayBlur.toFixed(2)}px`);
  overlay.style.setProperty("--deep-ring-scale", ringScale.toFixed(4));
  overlay.style.setProperty("--deep-ring-opacity", ringOpacity.toFixed(3));
}

const PANORAMA_RADIUS = 20;

const PANORAMA_ROTATION_Y = Math.PI / 2;

/** 从球体内侧看会左右颠倒，用 U 轴镜像校正房间方向。 */
const PANORAMA_TEXTURE_REPEAT_X = -1;
const PANORAMA_TEXTURE_OFFSET_X = 1;

const CAMERA_DISTANCE = 0.1;

/** 将送入 GPU 的全景图限制在 4K，降低房间切换时的显存峰值。 */
const GPU_PANORAMA_MAX_WIDTH = 4096;

const GPU_PANORAMA_MAX_HEIGHT = 2048;

const PANORAMA_TRANSITION_DURATION = 860;

const PANORAMA_DEEP_TRANSITION_COVER_POINT = 0.42;

/** 换图和重置视角都在遮罩完全不透明时进行。 */
const PANORAMA_DEEP_TRANSITION_MAX_OPACITY = 1;

const PANORAMA_SPHERE_SEGMENTS: [number, number] = [64, 40];

type TRoomId =
  | "living-room"
  | "dining-room"
  | "kitchen"
  | "bathroom"
  | "master-bedroom";
type TTextureState = "loading" | "switching" | "ready" | "fallback" | "error";

type TVector3Tuple = [number, number, number];

interface IVRControlsApi extends IResettableControls {
  enabled: boolean;
  enableDamping: boolean;
  getAzimuthalAngle: () => number;
  minPolarAngle: number;
  maxPolarAngle: number;
  setAzimuthalAngle: (angle: number) => void;
  setPolarAngle: (angle: number) => void;
  update: () => void;
}

/** 视角以度为单位，yaw 向右为正，pitch 向上为正。 */
interface IRoomInitialView {
  yaw: number;
  pitch: number;
}

interface IRoomOption {
  id: TRoomId;
  label: string;
  subtitle: string;
  description: string;
  url: string;
  accent: string;
  initialView: IRoomInitialView;
  hotspots: readonly IRoomHotspot[];
}

/** 水平朝向为 0° 时镜头朝 −Z。背面的热点不挂载 HTML 按钮，避免标签投到镜头前方。 */
function isHotspotInFrontHemisphere(
  position: TVector3Tuple,
  heading: number,
): boolean {
  const headingRadians = MathUtils.degToRad(heading);
  const cameraForwardX = -Math.sin(headingRadians);
  const cameraForwardZ = -Math.cos(headingRadians);
  const horizontalDot =
    position[0] * cameraForwardX + position[2] * cameraForwardZ;

  return horizontalDot > 0;
}

/** 水平视线对应 90° 极角。复位时暂停阻尼，让新房间的朝向立即生效。 */
function applyRoomInitialView(
  controls: IVRControlsApi | null,
  initialView: IRoomInitialView,
): void {
  if (!controls) return;

  const targetAzimuth = MathUtils.degToRad(initialView.yaw);
  const unclampedPolar = MathUtils.degToRad(90 - initialView.pitch);
  const targetPolar = MathUtils.clamp(
    unclampedPolar,
    controls.minPolarAngle,
    controls.maxPolarAngle,
  );
  const previousDamping = controls.enableDamping;

  controls.enableDamping = false;
  resetControls(controls);

  controls.setAzimuthalAngle(targetAzimuth);
  controls.setPolarAngle(targetPolar);
  controls.update();
  controls.enableDamping = previousDamping;
}

interface IRoomStyle extends React.CSSProperties {
  "--room-accent": string;
}

interface IRoomHotspot {
  id: TRoomId;
  label: string;
  description: string;
  /** 门洞在全景球内的 [x, y, z] 坐标，更换照片时按门洞方向重新定位。 */
  position: TVector3Tuple;
  accent: string;
}

const ROOM_OPTIONS: readonly IRoomOption[] = [
  {
    id: "living-room",
    label: "客厅",
    subtitle: "公共空间",
    description: "拖动查看客厅，点击门口的标签前往相邻房间。",
    url: getRoomImageUrl("客厅.jpg"),
    accent: "#8cd6ff",
    initialView: { yaw: 0, pitch: 6 },
    hotspots: [
      {
        id: "master-bedroom",
        label: "主卧",
        description: "从客厅左侧的门洞进入主卧，查看休息空间。",
        position: [-4.15, -1.79, -6.12],
        accent: "#b197fc",
      },
      {
        id: "dining-room",
        label: "餐厅",
        description: "从客厅中部的餐桌方向进入餐厅，查看公共区域的用餐动线。",
        position: [-1.09, -2, -7.28],
        accent: "#ffd166",
      },
      {
        id: "bathroom",
        label: "卫生间",
        description: "从客厅右侧的门洞进入卫生间，查看卫浴空间。",
        position: [2.22, -1.65, -7.08],
        accent: "#74c0fc",
      },
      {
        id: "kitchen",
        label: "厨房",
        description: "从客厅最右侧的入口进入厨房，查看操作台和收纳布局。",
        position: [3.52, -1.99, -6.46],
        accent: "#63e6be",
      },
    ],
  },
  {
    id: "dining-room",
    label: "餐厅",
    subtitle: "用餐空间",
    description: "转动视角可以看到餐桌和通往其他房间的门。",
    url: getRoomImageUrl("餐厅.jpg"),
    accent: "#ffd166",
    initialView: { yaw: -120, pitch: 18 },
    /** 餐厅的门分布在两个方向，分别在约 289° 和 33° 的视角可见。 */
    hotspots: [
      {
        id: "living-room",
        label: "客厅",
        description: "从餐厅左侧的公共区域入口回到客厅。",
        position: [3.34, -4, -5.76],
        accent: "#8cd6ff",
      },
      {
        id: "master-bedroom",
        label: "主卧",
        description: "从餐厅右侧的门洞进入主卧，查看休息空间。",
        position: [6.29, -4.61, 0.36],
        accent: "#b197fc",
      },
      {
        id: "bathroom",
        label: "卫生间",
        description: "从餐厅进入卫生间，查看卫浴空间。",
        position: [-5.43, -5.09, -2.48],
        accent: "#74c0fc",
      },
      {
        id: "kitchen",
        label: "厨房",
        description: "从餐厅中部右侧的门洞进入厨房，查看操作台和家电布局。",
        position: [-0.78, -5.2, -5.83],
        accent: "#63e6be",
      },
    ],
  },
  {
    id: "kitchen",
    label: "厨房",
    subtitle: "烹饪空间",
    description: "操作台旁的门通往餐厅。",
    url: getRoomImageUrl("厨房.jpg"),
    accent: "#63e6be",
    initialView: { yaw: -128, pitch: 18 },
    hotspots: [
      {
        id: "dining-room",
        label: "餐厅",
        description: "从厨房回到餐厅查看用餐空间。",
        position: [-7.45, -0.74, 0.8],
        accent: "#ffd166",
      },
    ],
  },
  {
    id: "bathroom",
    label: "卫生间",
    subtitle: "卫浴空间",
    description: "从这里可以前往主卧和餐厅。",
    url: getRoomImageUrl("卫生间.jpg"),
    accent: "#74c0fc",
    initialView: { yaw: 92, pitch: 10 },
    hotspots: [
      {
        id: "master-bedroom",
        label: "主卧",
        description: "从卫生间进入主卧查看休息空间。",
        position: [6.16, -3.29, -3.29],
        accent: "#b197fc",
      },
      {
        id: "dining-room",
        label: "餐厅",
        description: "从卫生间右侧的公共区域入口回到餐厅。",
        position: [6.32, -4.59, -0.09],
        accent: "#ffd166",
      },
    ],
  },
  {
    id: "master-bedroom",
    label: "主卧",
    subtitle: "休息空间",
    description: "拖动查看床位和窗户，点击门口标签离开主卧。",
    url: getRoomImageUrl("主卧.jpg"),
    accent: "#b197fc",
    initialView: { yaw: -270, pitch: 18 },
    hotspots: [
      {
        id: "bathroom",
        label: "卫生间",
        description: "从主卧进入卫生间查看卫浴空间。",
        position: [5.53, -3.35, 4.23],
        accent: "#74c0fc",
      },
      {
        id: "kitchen",
        label: "厨房",
        description: "从主卧右侧的厨房入口进入厨房，查看操作台和收纳布局。",
        position: [3.7, -3.55, 5.79],
        accent: "#63e6be",
      },
      {
        id: "living-room",
        label: "客厅",
        description: "从主卧最右侧的公共区域入口回到客厅。",
        position: [2.94, -5.03, 5.25],
        accent: "#8cd6ff",
      },
    ],
  },
];

const DEFAULT_ROOM: IRoomOption =
  ROOM_OPTIONS.find((option) => option.id === "living-room") ?? ROOM_OPTIONS[0];

const TEXTURE_STATE_LABELS: Record<
  TTextureState,
  { title: string; description: string }
> = {
  loading: { title: "正在加载", description: "准备房屋全景" },
  switching: { title: "切换中", description: "正在进入房间" },
  ready: { title: "全景就绪", description: "拖动查看四周" },
  fallback: { title: "全景图加载失败", description: "点当前房间重试" },
  error: { title: "切换失败", description: "保留当前房间，请重试" },
};

function VRHouse(): React.JSX.Element {
  const viewerRef = useRef<HTMLElement | null>(null);

  const controlsRef = useRef<IVRControlsApi | null>(null);

  const rendererRef = useRef<WebGLRenderer | null>(null);

  const currentTextureRef = useRef<Texture | null>(null);

  const incomingTextureRef = useRef<Texture | null>(null);
  const outgoingTextureRef = useRef<Texture | null>(null);

  const pendingTextureDisposalsRef = useRef<Set<Texture>>(new Set());

  const currentRoomIdRef = useRef<TRoomId>(DEFAULT_ROOM.id);

  const requestIdRef = useRef(0);

  const transitionFrameRef = useRef<number | null>(null);

  const deepTransitionOverlayRef = useRef<HTMLDivElement | null>(null);

  const headingValueRef = useRef(0);

  const hotspotPointerRef = useRef<{ id: TRoomId; x: number; y: number } | null>(null);

  const mountedRef = useRef(true);

  const initialViewAppliedRef = useRef(false);

  // StrictMode 重挂载时用代次区分两次加载，旧图片回调可能更晚到达。
  const lifecycleIdRef = useRef(0);

  const [texture, setTexture] = useState<Texture | null>(null);

  const [activeRoomId, setActiveRoomId] = useState<TRoomId>(DEFAULT_ROOM.id);

  const [textureState, setTextureState] = useState<TTextureState>("loading");

  const [selectedRoomId, setSelectedRoomId] = useState<TRoomId | null>(null);

  const [autoRotate, setAutoRotate] = useState(false);

  const [heading, setHeading] = useState(0);

  const [isFullscreen, setIsFullscreen] = useState(false);

  const [isSwitching, setIsSwitching] = useState(false);

  /** 等材质换图后再释放旧纹理，避免当前帧仍在采样它。 */
  const scheduleTextureDisposal = useCallback(
    (textureToDispose: Texture): void => {
      const pendingDisposals = pendingTextureDisposalsRef.current;
      if (pendingDisposals.has(textureToDispose)) return;

      pendingDisposals.add(textureToDispose);
      requestAnimationFrame(() => {
        if (!pendingDisposals.delete(textureToDispose)) return;
        disposeTexture(textureToDispose);
      });
    },
    [],
  );

  /** 优先在 ImageBitmap 解码时缩小照片。每次进房间单独加载，离开后释放。 */
  const loadRoomTexture = useCallback(
    (option: IRoomOption): Promise<Texture> => {
      const lifecycleId = lifecycleIdRef.current;
      const texturePromise = new Promise<Texture>((resolve, reject) => {
        const finishLoading = (loadedTexture: Texture): void => {
          if (!mountedRef.current || lifecycleId !== lifecycleIdRef.current) {
            disposeTexture(loadedTexture);
            reject(new Error("VR 看房组件已卸载"));
            return;
          }

          configureTextureSampling(loadedTexture, rendererRef.current, {
            maxAnisotropy: 2,
            generateMipmaps: false,
          });

          loadedTexture.repeat.x = PANORAMA_TEXTURE_REPEAT_X;
          loadedTexture.offset.x = PANORAMA_TEXTURE_OFFSET_X;
          loadedTexture.needsUpdate = true;
          resolve(loadedTexture);
        };

        const handleLoadingError = (): void => {
          reject(new Error("房屋全景纹理加载失败"));
        };

        if (
          typeof createImageBitmap === "function" &&
          typeof fetch === "function"
        ) {
          const loader = new ImageBitmapLoader();
          const { width, height } = getGpuPanoramaSize(rendererRef.current);

          loader.setOptions({
            // ImageBitmap 的上下翻转必须在解码时设置。
            imageOrientation: "flipY",
            premultiplyAlpha: "none",
            resizeWidth: width,
            resizeHeight: height,
            resizeQuality: "high",
          });

          loader.load(
            option.url,
            (imageBitmap) => finishLoading(new Texture(imageBitmap)),
            undefined,
            handleLoadingError,
          );
          return;
        }

        const loader = new TextureLoader();
        loader.load(option.url, finishLoading, undefined, handleLoadingError);
      });

      return texturePromise;
    },
    [],
  );

  useEffect(() => {
    lifecycleIdRef.current += 1;
    mountedRef.current = true;
    const transitionOverlay = deepTransitionOverlayRef.current;
    const pendingTextureDisposals = pendingTextureDisposalsRef.current;

    return () => {
      mountedRef.current = false;
      lifecycleIdRef.current += 1;
      requestIdRef.current += 1;

      if (transitionFrameRef.current !== null) {
        cancelAnimationFrame(transitionFrameRef.current);
        transitionFrameRef.current = null;
      }

      if (controlsRef.current) {
        controlsRef.current.enabled = true;
      }
      updateDeepTransitionOverlay(transitionOverlay, 0);

      // 转场中同一纹理可能同时被几个 ref 引用，按对象去重后释放。
      const texturesToDispose = new Set<Texture>();
      const currentTexture = currentTextureRef.current;
      const incomingTexture = incomingTextureRef.current;
      const outgoingTexture = outgoingTextureRef.current;

      if (currentTexture) texturesToDispose.add(currentTexture);
      if (incomingTexture) texturesToDispose.add(incomingTexture);
      if (outgoingTexture) texturesToDispose.add(outgoingTexture);
      pendingTextureDisposals.forEach((pendingTexture) => {
        texturesToDispose.add(pendingTexture);
      });

      texturesToDispose.forEach((textureToDispose) => {
        disposeTexture(textureToDispose);
      });
      pendingTextureDisposals.clear();
      currentTextureRef.current = null;
      incomingTextureRef.current = null;
      outgoingTextureRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const requestId = requestIdRef.current;

    void loadRoomTexture(DEFAULT_ROOM)
      .then((loadedTexture) => {
        if (
          cancelled ||
          !mountedRef.current ||
          requestId !== requestIdRef.current
        ) {
          scheduleTextureDisposal(loadedTexture);
          return;
        }

        currentTextureRef.current = loadedTexture;
        currentRoomIdRef.current = DEFAULT_ROOM.id;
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
  }, [loadRoomTexture, scheduleTextureDisposal]);

  useEffect(() => {
    const syncFullscreenState = (): void => {
      setIsFullscreen(document.fullscreenElement === viewerRef.current);
    };

    document.addEventListener("fullscreenchange", syncFullscreenState);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreenState);
    };
  }, []);

  const handleReset = useCallback(
    (roomId: TRoomId = currentRoomIdRef.current): void => {
      const currentRoom =
        ROOM_OPTIONS.find((option) => option.id === roomId) ?? DEFAULT_ROOM;

      applyRoomInitialView(controlsRef.current, currentRoom.initialView);
      setSelectedRoomId(null);
      setAutoRotate(false);

      const nextHeading = controlsRef.current
        ? normalizeAzimuthalHeading(controlsRef.current.getAzimuthalAngle())
        : normalizeAzimuthalHeading(
            MathUtils.degToRad(currentRoom.initialView.yaw),
          );
      headingValueRef.current = nextHeading;
      setHeading(nextHeading);
    },
    [setAutoRotate],
  );

  /** 纹理和控制器可能先后就绪，客厅初始视角只应用一次。 */
  useEffect(() => {
    if (
      initialViewAppliedRef.current ||
      texture === null ||
      textureState !== "ready" ||
      activeRoomId !== DEFAULT_ROOM.id
    ) {
      return;
    }

    initialViewAppliedRef.current = true;
    handleReset();
  }, [activeRoomId, handleReset, texture, textureState]);

  /** 先盖住旧画面，再换纹理和相机朝向。新房间绘出一帧后揭开遮罩。 */
  const startTextureTransition = useCallback(
    (nextTexture: Texture, nextRoomId: TRoomId, requestId: number): void => {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        scheduleTextureDisposal(nextTexture);
        return;
      }

      const outgoingTexture = currentTextureRef.current;

      if (!outgoingTexture) {
        setTexture(nextTexture);
        incomingTextureRef.current = null;
        outgoingTextureRef.current = null;
        currentTextureRef.current = nextTexture;
        currentRoomIdRef.current = nextRoomId;
        setActiveRoomId(nextRoomId);
        updateDeepTransitionOverlay(deepTransitionOverlayRef.current, 0);
        setIsSwitching(false);
        setTextureState("ready");
        handleReset(nextRoomId);
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
        return;
      }

      incomingTextureRef.current = nextTexture;
      outgoingTextureRef.current = outgoingTexture;
      updateDeepTransitionOverlay(deepTransitionOverlayRef.current, 0);

      const coverDuration =
        PANORAMA_TRANSITION_DURATION * PANORAMA_DEEP_TRANSITION_COVER_POINT;
      const revealDuration =
        PANORAMA_TRANSITION_DURATION *
        (1 - PANORAMA_DEEP_TRANSITION_COVER_POINT);
      const coverStartedAt = performance.now();
      let revealStartedAt: number | null = null;

      /** 中断可能发生在换图前后，只回收已脱离当前材质的纹理。 */
      const stopInterruptedTransition = (): void => {
        transitionFrameRef.current = null;

        const currentTexture = currentTextureRef.current;
        const incomingTexture = incomingTextureRef.current;
        const interruptedOutgoingTexture = outgoingTextureRef.current;
        if (incomingTexture && incomingTexture !== currentTexture) {
          scheduleTextureDisposal(incomingTexture);
        }
        if (
          interruptedOutgoingTexture &&
          interruptedOutgoingTexture !== currentTexture
        ) {
          scheduleTextureDisposal(interruptedOutgoingTexture);
        }
        incomingTextureRef.current = null;
        outgoingTextureRef.current = null;
      };

      const transitionIsCurrent = (): boolean =>
        mountedRef.current && requestId === requestIdRef.current;

      const finishTransition = (): void => {
        transitionFrameRef.current = null;
        updateDeepTransitionOverlay(deepTransitionOverlayRef.current, 0);
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
        setIsSwitching(false);
        setTextureState("ready");
      };

      const animateReveal = (timestamp: number): void => {
        if (!transitionIsCurrent()) {
          stopInterruptedTransition();
          return;
        }

        if (revealStartedAt === null) revealStartedAt = timestamp;
        const revealProgress = Math.min(
          1,
          (timestamp - revealStartedAt) / revealDuration,
        );
        const fullProgress =
          PANORAMA_DEEP_TRANSITION_COVER_POINT +
          revealProgress * (1 - PANORAMA_DEEP_TRANSITION_COVER_POINT);
        updateDeepTransitionOverlay(
          deepTransitionOverlayRef.current,
          fullProgress,
        );

        if (revealProgress < 1) {
          transitionFrameRef.current = requestAnimationFrame(animateReveal);
          return;
        }

        finishTransition();
      };

      /** 给新纹理留一帧上传时间，避免揭开遮罩时闪出旧画面。 */
      const beginRevealAfterIncomingFrame = (): void => {
        if (!transitionIsCurrent()) {
          stopInterruptedTransition();
          return;
        }

        const textureToDispose = outgoingTextureRef.current;
        outgoingTextureRef.current = null;
        if (textureToDispose && textureToDispose !== currentTextureRef.current) {
          scheduleTextureDisposal(textureToDispose);
        }

        transitionFrameRef.current = requestAnimationFrame(animateReveal);
      };

      const commitTargetRoomBehindCover = (): void => {
        if (!transitionIsCurrent()) {
          stopInterruptedTransition();
          return;
        }

        currentTextureRef.current = nextTexture;
        currentRoomIdRef.current = nextRoomId;
        incomingTextureRef.current = null;
        setTexture(nextTexture);
        setActiveRoomId(nextRoomId);
        handleReset(nextRoomId);

        transitionFrameRef.current = requestAnimationFrame(
          beginRevealAfterIncomingFrame,
        );
      };

      const animateCover = (timestamp: number): void => {
        if (!mountedRef.current || requestId !== requestIdRef.current) {
          stopInterruptedTransition();
          return;
        }

        const coverProgress = Math.min(
          1,
          (timestamp - coverStartedAt) / coverDuration,
        );
        updateDeepTransitionOverlay(
          deepTransitionOverlayRef.current,
          coverProgress * PANORAMA_DEEP_TRANSITION_COVER_POINT,
        );

        if (coverProgress < 1) {
          transitionFrameRef.current = requestAnimationFrame(animateCover);
          return;
        }

        updateDeepTransitionOverlay(
          deepTransitionOverlayRef.current,
          PANORAMA_DEEP_TRANSITION_COVER_POINT,
        );
        transitionFrameRef.current = requestAnimationFrame(
          commitTargetRoomBehindCover,
        );
      };

      transitionFrameRef.current = requestAnimationFrame(animateCover);
    },
    [deepTransitionOverlayRef, handleReset, scheduleTextureDisposal],
  );

  const handleRoomChange = useCallback(
    (nextRoomId: TRoomId): void => {
      const retryingActiveRoom =
        nextRoomId === activeRoomId &&
        texture === null &&
        (textureState === "fallback" || textureState === "error");

      if (isSwitching || (nextRoomId === activeRoomId && !retryingActiveRoom)) {
        return;
      }

      const nextOption =
        ROOM_OPTIONS.find((option) => option.id === nextRoomId) ?? DEFAULT_ROOM;
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;

      const currentTexture = currentTextureRef.current;
      const staleIncomingTexture = incomingTextureRef.current;
      const staleOutgoingTexture = outgoingTextureRef.current;
      if (staleIncomingTexture && staleIncomingTexture !== currentTexture) {
        scheduleTextureDisposal(staleIncomingTexture);
      }
      if (staleOutgoingTexture && staleOutgoingTexture !== currentTexture) {
        scheduleTextureDisposal(staleOutgoingTexture);
      }
      incomingTextureRef.current = null;
      outgoingTextureRef.current = null;

      if (transitionFrameRef.current !== null) {
        cancelAnimationFrame(transitionFrameRef.current);
        transitionFrameRef.current = null;
      }

      updateDeepTransitionOverlay(deepTransitionOverlayRef.current, 0);

      // 加载时冻结阻尼，旧画面会停在点击房间时的角度。
      setAutoRotate(false);
      if (controlsRef.current) {
        controlsRef.current.enabled = false;
      }

      setIsSwitching(true);
      setTextureState("switching");

      void loadRoomTexture(nextOption)
        .then((nextTexture) => {
          startTextureTransition(nextTexture, nextRoomId, requestId);
        })
        .catch(() => {
          if (!mountedRef.current || requestId !== requestIdRef.current) {
            return;
          }

          setActiveRoomId(currentRoomIdRef.current);
          setSelectedRoomId(null);
          setIsSwitching(false);
          updateDeepTransitionOverlay(deepTransitionOverlayRef.current, 0);
          if (controlsRef.current) {
            controlsRef.current.enabled = true;
          }
          incomingTextureRef.current = null;
          outgoingTextureRef.current = null;
          setTextureState("error");
        });
    },
    [
      activeRoomId,
      deepTransitionOverlayRef,
      isSwitching,
      loadRoomTexture,
      scheduleTextureDisposal,
      setAutoRotate,
      startTextureTransition,
      texture,
      textureState,
    ],
  );

  const handleRoomLabelClick = useCallback(
    (roomId: TRoomId): void => {
      // 三维热点仍可收到指针事件，转场中要跳过点击。
      if (isSwitching) return;

      handleRoomChange(roomId);
    },
    [handleRoomChange, isSwitching],
  );

  const activeRoom =
    ROOM_OPTIONS.find((option) => option.id === activeRoomId) ?? DEFAULT_ROOM;
  const activeRoomHotspots = activeRoom.hotspots;
  const visibleActiveRoomHotspots = activeRoomHotspots.filter((hotspot) =>
    isHotspotInFrontHemisphere(hotspot.position, heading),
  );
  const selectedRoom = selectedRoomId
    ? ROOM_OPTIONS.find((option) => option.id === selectedRoomId)
    : undefined;
  const displayedRoom = selectedRoom ?? activeRoom;
  const textureStatus = TEXTURE_STATE_LABELS[textureState];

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

  return (
    <section
      ref={viewerRef}
      className={styles.container}
      aria-label="VR 模拟看房"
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
          onPointerMissed={() => setSelectedRoomId(null)}
        >
          <color attach="background" args={["#07111f"]} />

          <mesh
            rotation={[0, PANORAMA_ROTATION_Y, 0]}
            frustumCulled={false}
          >
            <sphereGeometry
              args={[PANORAMA_RADIUS, ...PANORAMA_SPHERE_SEGMENTS]}
            />
            <meshBasicMaterial
              // 首次有贴图时重建材质以启用 USE_MAP，后续换房沿用材质。
              key={texture ? "panorama-textured" : "panorama-fallback"}
              map={texture ?? undefined}
              color={texture ? "#ffffff" : "#172b43"}
              side={BackSide}
              transparent={false}
              opacity={1}
              depthWrite
              toneMapped={false}
            />
          </mesh>

          <OrbitControls
            ref={(instance) => {
              controlsRef.current = instance;
            }}
            makeDefault
            enablePan={false}
            enableZoom={false}
            enabled={!isSwitching}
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

          {!isSwitching ? (
            /* 不同房间可以有同名目标，按来源房间重建热点层。 */
            <group key={`hotspots-${activeRoomId}`}>
              {visibleActiveRoomHotspots.map((hotspot) => {
                const active = hotspot.id === selectedRoomId;
                const hotspotStyle: IRoomStyle = {
                  "--room-accent": hotspot.accent,
                };

                return (
                  <Billboard
                    key={`${activeRoomId}-${hotspot.id}`}
                    position={hotspot.position}
                    follow
                  >
                    <Html center distanceFactor={8} position={[0, 0.55, 0]}>
                      <button
                        type="button"
                        className={
                          styles.hotspotButton +
                          (active ? " " + styles.hotspotButtonActive : "")
                        }
                        style={hotspotStyle}
                        data-hotspot-room={activeRoomId}
                        data-hotspot-target={hotspot.id}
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
                          handleRoomLabelClick(hotspot.id);
                        }}
                      >
                        <span
                          className={styles.hotspotDot}
                          aria-hidden="true"
                        />
                        <span>{hotspot.label}</span>
                      </button>
                    </Html>
                  </Billboard>
                );
              })}
            </group>
          ) : null}
        </Canvas>

        <div className={styles.vignette} aria-hidden="true" />

        <div
          ref={deepTransitionOverlayRef}
          className={styles.deepTransitionOverlay}
          aria-hidden="true"
        />
      </div>

      <header className={styles.header}>
        <div className={styles.headingBlock}>
          <p className={styles.eyebrow}>IMMERSIVE HOME / VR TOUR</p>
          <h1>VR 模拟看房</h1>
          <p className={styles.subtitle}>
            从客厅出发，点击房间标签进入餐厅、厨房、卫生间或主卧全景。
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
        </div>
      </header>

      <section
        className={styles.roomPanel}
        aria-label="房间导航"
        aria-busy={isSwitching}
      >
        <div className={styles.roomPanelHeader}>
          <div>
            <p className={styles.panelKicker}>ROOM NAVIGATION</p>
            <h2>选择空间</h2>
          </div>
          <span className={styles.roomCount}>{ROOM_OPTIONS.length} ROOMS</span>
        </div>

        <div className={styles.roomTabs}>
          {ROOM_OPTIONS.map((option) => {
            const active = option.id === activeRoomId;
            const retryable =
              active &&
              texture === null &&
              (textureState === "fallback" || textureState === "error");
            const roomStyle: IRoomStyle = {
              "--room-accent": option.accent,
            };

            return (
              <button
                key={option.id}
                type="button"
                className={
                  styles.roomTab + (active ? " " + styles.roomTabActive : "")
                }
                style={roomStyle}
                title={option.description}
                disabled={isSwitching || (active && !retryable)}
                aria-pressed={active}
                onClick={() => handleRoomLabelClick(option.id)}
              >
                <span
                  className={styles.roomTabThumbnailPlaceholder}
                  aria-hidden="true"
                >
                  {option.label.slice(0, 2)}
                </span>
                <span className={styles.roomTabContent}>
                  <strong>{option.label}</strong>
                  <small>{option.subtitle}</small>
                </span>
                <span className={styles.roomTabState}>
                  {retryable ? "重试" : active ? "当前" : "进入"}
                </span>
              </button>
            );
          })}
        </div>

        <p className={styles.roomNote}>
          {isSwitching
            ? "正在切换房间…"
            : "选择房间，或点击全景中的门口标签前往。"}
        </p>
      </section>

      <aside className={styles.infoPanel} aria-live="polite">
        <p className={styles.panelKicker}>
          {selectedRoom ? "SELECTED ROOM" : "CURRENT ROOM"}
        </p>
        <h2>{displayedRoom.label}</h2>
        <p>{displayedRoom.description}</p>
        <span className={styles.headingReadout}>
          当前方位 <b>{heading.toString().padStart(3, "0")}°</b>
        </span>
      </aside>

      <div className={styles.toolbar} role="toolbar" aria-label="看房控制">
        <button
          type="button"
          className={styles.controlButton}
          onClick={() => handleReset()}
          disabled={isSwitching}
          aria-label="重置房间视角"
        >
          <span aria-hidden="true">↺</span>
          <span>重置视角</span>
        </button>
        <button
          type="button"
          className={
            styles.controlButton +
            (autoRotate ? " " + styles.controlButtonActive : "")
          }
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

export default VRHouse;
