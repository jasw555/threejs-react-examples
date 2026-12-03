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

/**
 * VR 模拟看房页面。
 *
 * 每个房间对应一张 2:1 等距柱状全景图，用户可以通过 2D 房间列表或球面热点切换。
 * 图片加载、GPU 尺寸控制、纹理释放和固定视角转场都集中在此文件，便于学习完整的
 * “大图资源 → Three.js 纹理 → 深入遮罩 → 新房间初始视角 → 房间导航”链路。
 * 图片和配置均来自下面的单文件数据：每个房间可以单独定义相邻热点和进入角度。
 * 这些图片来自 public/images/vr-house，浏览器访问时不需要携带 public 目录。
 * 拼接 BASE_URL 可以兼容项目部署在根路径或子路径下的情况。
 */
const PANORAMA_IMAGE_BASE = `${import.meta.env.BASE_URL}images/vr-house/`;

/**
 * 文件名包含中文，显式编码后再交给浏览器请求，避免部署到不同服务器时出现 404。
 * 这里只编码文件名，不会影响 BASE_URL 中可能存在的子路径。
 * @param fileName public/images/vr-house 下的原始文件名，例如“客厅.jpg”。
 * @returns 可直接交给浏览器和 Three.js loader 请求的编码后 URL。
 */
function getRoomImageUrl(fileName: string): string {
  return PANORAMA_IMAGE_BASE + encodeURIComponent(fileName);
}

/**
 * 计算当前 WebGL 设备可接受的全景纹理尺寸，并保持 2:1 等距柱状投影比例。
 * @param renderer 当前 WebGL 渲染器；尚未创建时使用项目定义的上限作为保守值。
 * @returns 解码/上传到 GPU 时使用的宽度和高度，单位是像素。
 */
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

/**
 * 缓出曲线：开始变化较快，接近终点时逐渐减速。
 * @param progress 0～1 的线性进度。
 * @returns 经过缓出的 0～1 进度。
 */
function easeOutCubic(progress: number): number {
  return 1 - Math.pow(1 - progress, 3);
}

/**
 * 缓入曲线：开始变化较慢，接近终点时逐渐加深。
 * @param progress 0～1 的线性进度。
 * @returns 经过缓入的 0～1 进度。
 */
function easeInCubic(progress: number): number {
  return progress * progress * progress;
}

/**
 * 将固定视角转场的进度写入 DOM 遮罩 CSS 变量。
 *
 * 遮罩使用 DOM 而不是 Three.js 平面，是因为它不需要额外的几何体、材质和深度测试；
 * 每一帧只修改几个 CSS 变量，既能形成“深入”的视觉效果，也不会改变 OrbitControls
 * 实际保存的 camera position、target 或 zoom。遮罩到达最深点后会先完整绘制一帧，
 * 动画逻辑再提交新房间；因此纹理替换和相机重置都发生在用户看不到的阶段。
 *
 * @param overlay 转场遮罩元素；组件尚未完成首次渲染时允许为 null。
 * @param progress 转场线性进度，函数内部会限制到 0～1。
 */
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

  // 前半段把遮罩推向最深处，后半段再把遮罩平滑拉开。
  const coverEase = easeInCubic(coverProgress);
  const revealEase = easeOutCubic(revealProgress);
  const overlayOpacity =
    safeProgress <= coverPoint
      ? coverEase * PANORAMA_DEEP_TRANSITION_MAX_OPACITY
      : (1 - revealEase) * PANORAMA_DEEP_TRANSITION_MAX_OPACITY;

  // scale、blur 和中心光环共同制造“向前深入”的感觉，但它们只作用于遮罩层。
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

/**
 * 全景球半径，单位是 Three.js 世界单位。
 * 球体只作为包裹相机的显示容器，半径不会改变全景图本身的视差。
 */
const PANORAMA_RADIUS = 20;

/** 全景球绕 Y 轴的旋转角度，单位是弧度，用于对齐等距柱状图片的中心方向。 */
const PANORAMA_ROTATION_Y = Math.PI / 2;

/**
 * 全景图水平方向的 UV 镜像参数。
 *
 * SphereGeometry 默认按照球体外部的 UV 方向生成坐标；观察者位于球体内部并使用
 * BackSide 时，画面左右方向会与原始等距柱状图片相反。repeat=-1 会把 U 坐标反转，
 * offset=1 把反转后的范围重新放回 [0, 1]，不会改变 public 中的原始图片。
 */
const PANORAMA_TEXTURE_REPEAT_X = -1;
const PANORAMA_TEXTURE_OFFSET_X = 1;

/** 相机离世界原点的初始距离，单位是世界单位，足够小以避免产生位移视差。 */
const CAMERA_DISTANCE = 0.1;

/**
 * GPU 上传时允许的最大纹理宽度，单位是像素。
 * 不修改 public 中的原图；支持 ImageBitmap 的浏览器会在解码阶段生成较小的 GPU 版本。
 * 4K 全景已经足够覆盖当前 Demo 的 1080p/高 DPI 画布，同时能显著降低纹理上传和显存占用。
 */
const GPU_PANORAMA_MAX_WIDTH = 4096;

/**
 * GPU 上传时允许的最大纹理高度，单位是像素。
 * 该值与最大宽度保持 2:1，符合 equirectangular 全景图的标准比例。
 */
const GPU_PANORAMA_MAX_HEIGHT = 2048;

/**
 * 房间切换深入转场的总时长，单位是毫秒。
 * 前 42% 用于完全遮住旧房间，后 58% 用于揭开新房间；两段之间还会保留两个完整
 * 浏览器帧，给 React 提交新纹理和 WebGL 首次上传留出安全窗口。
 */
const PANORAMA_TRANSITION_DURATION = 860;

/**
 * 遮罩达到最深处的时间比例，范围是 0～1。
 * 到达这个时间点时，旧房间已经被遮住，正好可以安全地切换纹理并重置新房间视角。
 */
const PANORAMA_DEEP_TRANSITION_COVER_POINT = 0.42;

/**
 * 深入遮罩的最大不透明度。
 * 必须达到 1：纹理替换和相机重置都发生在完全不透明的遮罩后方，不能让新旧画面的
 * 高亮区域从 1%～2% 的透明缝隙中泄漏，否则大尺寸纹理首次上传时容易被感知为闪屏。
 */
const PANORAMA_DEEP_TRANSITION_MAX_OPACITY = 1;

/**
 * 全景球几何细分数，数组顺序是 [经向 segments, 纬向 segments]。
 * 细分越高球面越圆，但顶点数量和每帧绘制成本也越高；全景贴图本身不会因此变清晰。
 */
const PANORAMA_SPHERE_SEGMENTS: [number, number] = [64, 40];

/** 房间配置使用的稳定 ID，必须和 ROOM_OPTIONS 中的房间及热点引用保持一致。 */
type TRoomId =
  | "living-room"
  | "dining-room"
  | "kitchen"
  | "bathroom"
  | "master-bedroom";
/** 纹理状态，决定页面顶部提示、切换锁定和错误重试入口。 */
type TTextureState = "loading" | "switching" | "ready" | "fallback" | "error";

/** 三维坐标元组，数组顺序固定为 [x, y, z]，单位是世界单位。 */
type TVector3Tuple = [number, number, number];

/** 只声明 VR 看房实际使用到的 OrbitControls API，避免依赖过大的实例类型。 */
interface IVRControlsApi extends IResettableControls {
  /** 是否允许 OrbitControls 处理输入和阻尼更新；转场期间会临时设为 false。 */
  enabled: boolean;
  /** 是否启用阻尼；设置固定初始视角时会临时关闭，确保一次 update 就到位。 */
  enableDamping: boolean;
  /** 返回当前水平旋转角，单位是弧度。 */
  getAzimuthalAngle: () => number;
  /** 垂直旋转的最小极角；用于把房间 pitch 配置限制在控制器允许范围内。 */
  minPolarAngle: number;
  /** 垂直旋转的最大极角；用于把房间 pitch 配置限制在控制器允许范围内。 */
  maxPolarAngle: number;
  /** 直接设置水平旋转角，单位是弧度。 */
  setAzimuthalAngle: (angle: number) => void;
  /** 直接设置俯仰对应的极角，单位是弧度。 */
  setPolarAngle: (angle: number) => void;
  /** 立即应用上面设置的角度变化。 */
  update: () => void;
}

/** 每张全景图进入时使用的初始视角，角度配置采用更容易调整的“度”。 */
interface IRoomInitialView {
  /** 水平旋转角，也可以理解为 yaw；正值向右旋转，单位是度。 */
  yaw: number;
  /** 俯仰角，也可以理解为 pitch；正值向上看、负值向下看，单位是度。 */
  pitch: number;
}

/** 每个房间的全景图、展示文案、初始视角和当前画面热点都集中在同一个配置对象中。 */
interface IRoomOption {
  /** 房间的稳定 ID，也是切换请求和房间状态判断的键。 */
  id: TRoomId;
  /** 房间的主显示名称。 */
  label: string;
  /** 房间用途的短描述。 */
  subtitle: string;
  /** 房间详情和信息面板使用的说明文字。 */
  description: string;
  /** 对应 public 图片的请求地址。 */
  url: string;
  /** 房间按钮和热点使用的强调色。 */
  accent: string;
  /** 进入该房间时恢复的初始水平旋转和俯仰角。 */
  initialView: IRoomInitialView;
  /** 当前全景图中实际展示的相邻房间标签；每个房间单独维护自己的数组。 */
  hotspots: readonly IRoomHotspot[];
}

/**
 * 判断热点是否位于相机当前水平方向的前半球。
 *
 * OrbitControls 的 heading=0° 时，相机从 +Z 侧看向原点，所以水平前向量是 [0, -1]；
 * heading 增大后，前向量为 [-sin(heading), -cos(heading)]。将它与热点的 [x, z]
 * 做点积，大于 0 表示夹角小于 90°，热点位于镜头前方；否则热点在背面，不应该创建
 * Html 节点。
 *
 * Drei Html 自带背面隐藏，但房间切换会在同一段转场中同时更换热点并重置相机。背面点
 * 仍然能得到一个镜像的二维投影，内部可见状态可能等到下一次拖拽才更新。这里先从数据层
 * 过滤后半球，既避免旧标签视觉残留，也避免不可见按钮继续留在可访问性树中。
 *
 * @param position 热点在全景球内部的 [x, y, z] 世界坐标；水平判断只使用 x 和 z。
 * @param heading 当前 OrbitControls 水平角，单位是度，范围为 0～359。
 * @returns true 表示热点位于相机前半球，可以交给 Html 继续投影。
 */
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

/**
 * 把某个房间的角度配置应用到 OrbitControls。
 *
 * OrbitControls 对外暴露的是球面方位角（azimuth）和极角（polar），而配置为了方便
 * 调整使用 yaw/pitch：水平线对应 polar=90°，所以 pitch 越大，polar 越小。函数先恢复
 * 控制器的基础距离和目标点，再用公开的 setAzimuthalAngle/setPolarAngle API 调整角度，不依赖内部
 * spherical 字段；临时关闭阻尼后调用一次 update，避免初始视角只移动一小段就停下。
 *
 * @param controls 当前 OrbitControls 实例；控制器尚未挂载时允许为 null。
 * @param initialView 当前房间的 yaw/pitch 配置，单位是度。
 */
function applyRoomInitialView(
  controls: IVRControlsApi | null,
  initialView: IRoomInitialView,
): void {
  if (!controls) return;

  const targetAzimuth = MathUtils.degToRad(initialView.yaw);
  const unclampedPolar = MathUtils.degToRad(90 - initialView.pitch);
  // 防止后续把示例 pitch 调到控制器允许范围之外，导致角度被 OrbitControls 悄悄截断。
  const targetPolar = MathUtils.clamp(
    unclampedPolar,
    controls.minPolarAngle,
    controls.maxPolarAngle,
  );
  const previousDamping = controls.enableDamping;

  controls.enableDamping = false;
  resetControls(controls);

  // three-stdlib 暴露了直接设置角度的方法，不需要依赖 OrbitControls 的内部 spherical 对象。
  controls.setAzimuthalAngle(targetAzimuth);
  controls.setPolarAngle(targetPolar);
  controls.update();
  controls.enableDamping = previousDamping;
}

/** CSSProperties 默认不包含自定义变量，用接口保证房间强调色保持严格类型。 */
interface IRoomStyle extends React.CSSProperties {
  /** 房间按钮和热点读取的 CSS 自定义颜色变量。 */
  "--room-accent": string;
}

/** 三维场景中的一个房间标签；它被嵌套在对应 IRoomOption 的 hotspots 数组中。 */
interface IRoomHotspot {
  /** 标签指向的目标房间 ID；当前房间的配置中不应重复填写自身。 */
  id: TRoomId;
  /** 三维标签显示的房间名称。 */
  label: string;
  /** 点击标签后用于说明和切换提示的文案。 */
  description: string;
  /**
   * 标签在球体内部的世界坐标，单位是世界单位，数组顺序为 [x, y, z]。
   *
   * 这里填写的是“门口/通道在全景球上的方向”，不是 CSS 的屏幕像素坐标：
   * - x 控制左右方向；
   * - y 控制上下方向，数值越小标签越靠近画面下方；
   * - z 控制前后方向，和 x 一起决定标签绕观察点的水平方位。
   *
   * 本示例按照用户截图中的红色文字，把标签放在对应门洞附近；如果更换全景素材，
   * 只需要继续调整这里的三维坐标，不需要改 Canvas、Billboard 或按钮渲染逻辑。
   */
  position: TVector3Tuple;
  /** 标签圆环、圆点和按钮的统一强调色。 */
  accent: string;
}

/**
 * 使用 public/images/vr-house 中的真实房屋全景素材。
 *
 * 每个对象都把“房间基本信息 + 初始视角 + 当前房间热点”写在一起：
 * - 修改某个房间时，只需要定位到一个对象；
 * - hotspots 只描述从当前全景图可以进入的相邻房间；
 * - position、label、description、accent 都只对当前房间生效。
 *
 * 客厅使用 living-room 作为稳定默认入口，即使后续调整列表顺序也不会改变默认房间。
 */
const ROOM_OPTIONS: readonly IRoomOption[] = [
  {
    // 默认入口：首次打开页面先加载客厅，其他房间通过列表或三维热点进入。
    id: "living-room",
    label: "客厅",
    subtitle: "公共空间",
    description: "从客厅开始浏览房屋，拖拽画面可以查看周围的空间细节。",
    url: getRoomImageUrl("客厅.jpg"),
    accent: "#8cd6ff",
    // 示例初始视角：水平正前方、视线保持在水平线；后续可直接调整这两个度数。
    initialView: { yaw: 0, pitch: 6 },
    /**
     * 客厅的四个入口与截图中的红色标注对应：从左到右依次是主卧、餐厅、卫生间、厨房。
     * 每个坐标都落在对应门洞附近，标签会随相机旋转保持在该门洞的三维方向上。
     */
    hotspots: [
      {
        id: "master-bedroom",
        label: "主卧",
        description: "从客厅左侧的门洞进入主卧，查看休息空间。",
        // 对照客厅截图：左侧卧室门口，红色“主卧”标签所在位置。
        position: [-4.15, -1.79, -6.12],
        accent: "#b197fc",
      },
      {
        id: "dining-room",
        label: "餐厅",
        description: "从客厅中部的餐桌方向进入餐厅，查看公共区域的用餐动线。",
        // 对照客厅截图：餐桌和过道附近，红色“餐厅”标签所在位置。
        position: [-1.09, -2, -7.28],
        accent: "#ffd166",
      },
      {
        id: "bathroom",
        label: "卫生间",
        description: "从客厅右侧的门洞进入卫生间，查看卫浴空间。",
        // 对照客厅截图：中右侧卫生间门洞，红色“卫生间”标签所在位置。
        position: [2.22, -1.65, -7.08],
        accent: "#74c0fc",
      },
      {
        id: "kitchen",
        label: "厨房",
        description: "从客厅最右侧的入口进入厨房，查看操作台和收纳布局。",
        // 对照客厅截图：右侧厨房门洞，红色“厨房”标签所在位置。
        position: [3.52, -1.99, -6.46],
        accent: "#63e6be",
      },
    ],
  },
  {
    // 公共区域的相邻空间，作为客厅之后的第一个浏览目标。
    id: "dining-room",
    label: "餐厅",
    subtitle: "用餐空间",
    description: "进入餐厅查看餐桌、动线以及和其他公共空间的连接关系。",
    url: getRoomImageUrl("餐厅.jpg"),
    accent: "#ffd166",
    // 示例：进入餐厅时略微向右上方看，方便把餐桌区域作为入口画面。
    initialView: { yaw: -120, pitch: 18 },
    /**
     * 餐厅在两张参考截图中分别展示了不同水平朝向，因此这里把四个相邻入口一次写全：
     * 客厅、主卧、卫生间、厨房会在各自门洞方向出现，转动视角后不会重复生成标签。
     */
    hotspots: [
      {
        id: "living-room",
        label: "客厅",
        description: "从餐厅左侧的公共区域入口回到客厅。",
        // 对照餐厅截图（方位 289°）：左下方客厅入口，红色“客厅”标签所在位置。
        position: [3.34, -4, -5.76],
        accent: "#8cd6ff",
      },
      {
        id: "master-bedroom",
        label: "主卧",
        description: "从餐厅右侧的门洞进入主卧，查看休息空间。",
        // 对照餐厅截图（方位 289°）：右下方卧室入口，红色“主卧”标签所在位置。
        position: [6.29, -4.61, 0.36],
        accent: "#b197fc",
      },
      {
        id: "bathroom",
        label: "卫生间",
        description: "从餐厅进入卫生间，查看卫浴空间。",
        // 对照餐厅截图（方位 033°）：左下方卫生间门洞，红色“卫生间”标签所在位置。
        position: [-5.43, -5.09, -2.48],
        accent: "#74c0fc",
      },
      {
        id: "kitchen",
        label: "厨房",
        description: "从餐厅中部右侧的门洞进入厨房，查看操作台和家电布局。",
        // 对照餐厅截图（方位 033°）：右下方厨房入口，红色“厨房”标签所在位置。
        position: [-0.78, -5.2, -5.83],
        accent: "#63e6be",
      },
    ],
  },
  {
    // 独立功能空间，热点颜色与房间列表颜色保持一致。
    id: "kitchen",
    label: "厨房",
    subtitle: "烹饪空间",
    description: "查看厨房的操作台、收纳和家电布局，感受实际使用动线。",
    url: getRoomImageUrl("厨房.jpg"),
    accent: "#63e6be",
    // 示例：厨房入口向左旋转一些，并稍微向下看操作台。
    initialView: { yaw: -128, pitch: 18 },
    /**
     * 厨房参考图中清晰可见的连通入口是餐厅；按照截图红色“餐厅”标注，
     * 只在左侧通往餐厅的门洞显示一个标签，避免把厨房内部墙面误标成其他房间。
     */
    hotspots: [
      {
        id: "dining-room",
        label: "餐厅",
        description: "从厨房回到餐厅查看用餐空间。",
        // 对照厨房截图：左前方通往餐厅的门洞，红色“餐厅”标签所在位置。
        position: [-7.45, -0.74, 0.8],
        accent: "#ffd166",
      },
    ],
  },
  {
    // 卫浴空间，使用蓝色强调色表示和水相关的视觉主题。
    id: "bathroom",
    label: "卫生间",
    subtitle: "卫浴空间",
    description: "进入卫生间查看卫浴设施和空间尺度。",
    url: getRoomImageUrl("卫生间.jpg"),
    accent: "#74c0fc",
    // 示例：卫生间从侧前方进入，视线略向下落在洗手台高度。
    initialView: { yaw: 92, pitch: 10 },
    /**
     * 卫生间参考图中红色标出了两个可达方向：主卧和餐厅；
     * 两个标签分别落在约 303° 方向的卧室门洞与公共区域入口。进入卫生间的 118°
     * 初始视角看向卫浴区，此时这两个点都在镜头背后，应该由 Html 自动隐藏。
     */
    hotspots: [
      {
        id: "master-bedroom",
        label: "主卧",
        description: "从卫生间进入主卧查看休息空间。",
        // 对照卫生间截图：中右侧卧室门洞，红色“主卧”标签所在位置。
        position: [6.16, -3.29, -3.29],
        accent: "#b197fc",
      },
      {
        id: "dining-room",
        label: "餐厅",
        description: "从卫生间右侧的公共区域入口回到餐厅。",
        // 对照卫生间截图：右下方通往餐厅的开口，红色“餐厅”标签所在位置。
        position: [6.32, -4.59, -0.09],
        accent: "#ffd166",
      },
    ],
  },
  {
    // 私密休息空间，使用紫色强调色区分于公共区域。
    id: "master-bedroom",
    label: "主卧",
    subtitle: "休息空间",
    description: "进入主卧查看床位、采光和整体休息氛围。",
    url: getRoomImageUrl("主卧.jpg"),
    accent: "#b197fc",
    initialView: { yaw: -270, pitch: 18 },
    /**
     * 主卧参考图中的三个红色标签分别指向卫生间、厨房和客厅；
     * 它们都位于主卧右侧的出入口区域，因此不再显示餐厅标签。
     */
    hotspots: [
      {
        id: "bathroom",
        label: "卫生间",
        description: "从主卧进入卫生间查看卫浴空间。",
        // 对照主卧截图：中部偏左的卫生间门洞，红色“卫生间”标签所在位置。
        position: [5.53, -3.35, 4.23],
        accent: "#74c0fc",
      },
      {
        id: "kitchen",
        label: "厨房",
        description: "从主卧右侧的厨房入口进入厨房，查看操作台和收纳布局。",
        // 对照主卧截图：中部偏右的厨房门洞，红色“厨房”标签所在位置。
        position: [3.7, -3.55, 5.79],
        accent: "#63e6be",
      },
      {
        id: "living-room",
        label: "客厅",
        description: "从主卧最右侧的公共区域入口回到客厅。",
        // 对照主卧截图：右下方通往客厅的开口，红色“客厅”标签所在位置。
        position: [2.94, -5.03, 5.25],
        accent: "#8cd6ff",
      },
    ],
  },
];

/** 从合并后的配置中按稳定 ID 找到默认入口，避免再维护一份重复的 DEFAULT_ROOM 对象。 */
const DEFAULT_ROOM: IRoomOption =
  ROOM_OPTIONS.find((option) => option.id === "living-room") ?? ROOM_OPTIONS[0];

const TEXTURE_STATE_LABELS: Record<
  TTextureState,
  { title: string; description: string }
> = {
  /** 页面首次请求客厅纹理或其他房间纹理尚未完成。 */
  loading: { title: "正在加载", description: "准备房屋全景" },
  /** 目标纹理已进入切换流程，按钮暂时锁定，当前相机保持冻结。 */
  switching: { title: "深入转场中", description: "保持当前视角进入新房间" },
  /** 当前房间纹理已显示，用户可以拖拽浏览。 */
  ready: { title: "全景就绪", description: "可拖拽浏览房间视角" },
  /** 图片失败但占位球体仍然可见，当前房间支持重试。 */
  fallback: { title: "回退模式", description: "图片加载失败，显示占位球体" },
  /** 切换目标失败，页面恢复到上一张可用房间纹理。 */
  error: { title: "切换失败", description: "保留当前房间，请重试" },
};

/**
 * VR 看房 Demo 保持所有逻辑在一个组件中：
 * 1. ImageBitmapLoader 按需异步解码，每次切换都重新创建目标纹理；
 * 2. Canvas 内绘制反向球体、房间标签和 OrbitControls；
 * 3. 单个球体在全遮罩后的安全帧中原子替换纹理，避免双透明球体产生单帧闪烁；
 * 4. DOM 覆盖层提供房间导航、状态、说明和基础控制。
 */
function VRHouse(): React.JSX.Element {
  // 最外层容器负责全屏，保证 Canvas 和导航面板同时进入全屏。
  const viewerRef = useRef<HTMLElement | null>(null);

  // OrbitControls ref 用于重置相机和读取当前水平朝向。
  const controlsRef = useRef<IVRControlsApi | null>(null);

  // 纹理加载时从渲染器读取设备各向异性过滤上限。
  const rendererRef = useRef<WebGLRenderer | null>(null);

  // 异步加载回调通过 ref 获取最新场景，避免闭包拿到旧的 React state。
  const currentTextureRef = useRef<Texture | null>(null);

  // 转场中的目标纹理和待淡出的旧纹理分别保存，便于异常中断或卸载时释放资源。
  const incomingTextureRef = useRef<Texture | null>(null);
  const outgoingTextureRef = useRef<Texture | null>(null);

  // 已经从场景移除、等待下一帧释放的纹理集合；不做缓存也不能省略 GPU 资源清理。
  const pendingTextureDisposalsRef = useRef<Set<Texture>>(new Set());

  // 当前房间 ID 的非响应式副本，供异步回调判断“迟到结果”是否仍属于当前场景。
  const currentRoomIdRef = useRef<TRoomId>(DEFAULT_ROOM.id);

  // 每次切换递增的请求序号；只允许最后一次用户选择提交到场景。
  const requestIdRef = useRef(0);

  // 过渡动画和方位读数都需要在卸载时停止或失效。
  const transitionFrameRef = useRef<number | null>(null);

  // DOM 深入遮罩引用；通过 CSS 变量动画化，不额外创建 Three.js 平面。
  const deepTransitionOverlayRef = useRef<HTMLDivElement | null>(null);

  // 仅保存上一次已经展示的整数方位，过滤 OrbitControls 的高频 change 事件。
  const headingValueRef = useRef(0);

  // DOM 房间标签不会提供 R3F 的 event.delta；记录按下位置，避免拖动标签后误切换房间。
  const hotspotPointerRef = useRef<{ id: TRoomId; x: number; y: number } | null>(null);

  // 组件挂载标记，阻止图片完成回调在页面离开后继续更新状态。
  const mountedRef = useRef(true);

  // 首张客厅纹理就绪后只应用一次客厅初始视角，避免后续房间切换被首屏逻辑覆盖。
  const initialViewAppliedRef = useRef(false);

  // 区分 StrictMode effect 重挂载前后，防止旧周期的图片回调污染当前场景状态。
  const lifecycleIdRef = useRef(0);

  // 当前球体使用的新纹理；初始失败时为 null 并显示占位材质。
  const [texture, setTexture] = useState<Texture | null>(null);

  // activeRoomId 驱动房间标签的激活样式和当前房间文案。
  const [activeRoomId, setActiveRoomId] = useState<TRoomId>(DEFAULT_ROOM.id);

  // 纹理状态机，决定顶部状态提示、房间按钮禁用和失败重试行为。
  const [textureState, setTextureState] = useState<TTextureState>("loading");

  // 用户在 3D 标签中选中的房间；为空时信息面板显示当前房间说明。
  const [selectedRoomId, setSelectedRoomId] = useState<TRoomId | null>(null);

  // 是否启用自动旋转，手动开始拖拽时会关闭以避免和用户操作竞争。
  const [autoRotate, setAutoRotate] = useState(false);

  // 当前水平朝向的整数角度，供底部/信息面板展示。
  const [heading, setHeading] = useState(0);

  // 浏览器全屏状态，控制全屏按钮的文案和图标。
  const [isFullscreen, setIsFullscreen] = useState(false);

  // 房间图片加载和深入转场期间锁定切换按钮，避免创建多个并行过渡层。
  const [isSwitching, setIsSwitching] = useState(false);

  /**
   * 把已经脱离场景的纹理延迟到下一帧释放。
   *
   * 先让 React/Three.js 完成材质 map 的替换，再调用 Texture.dispose，可以避免当前帧仍在
   * 采样旧纹理时突然丢失 GPU 资源。集合负责去重，组件卸载时会同步兜底释放其中的纹理。
   * @param textureToDispose 已经不再需要的纹理对象。
   */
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

  /**
   * 加载并标准化一张房间全景纹理。
   * 优先使用 ImageBitmapLoader：浏览器可以异步解码，并在进入 GPU 前把原图缩放到 4K。
   * 不支持 ImageBitmap 的旧环境再回退到 TextureLoader，保证页面仍然可以使用。
   * 每次调用都会重新创建 loader，不复用旧的 GPU 纹理、进行中的 Promise 或预取结果。
   * @param option 目标房间配置，url 负责图片请求。
   * @returns 完成解码、缩放和采样配置后的纹理 Promise。
   */
  const loadRoomTexture = useCallback(
    (option: IRoomOption): Promise<Texture> => {
      const lifecycleId = lifecycleIdRef.current;
      const texturePromise = new Promise<Texture>((resolve, reject) => {
        /** 统一处理两种 loader 的结果，并拦截组件卸载后的迟到回调。 */
        const finishLoading = (loadedTexture: Texture): void => {
          if (!mountedRef.current || lifecycleId !== lifecycleIdRef.current) {
            disposeTexture(loadedTexture);
            reject(new Error("VR 看房组件已卸载"));
            return;
          }

          // 每次请求都重新配置纹理；VR 纹理关闭 mipmap，并把各向异性上限控制为 2。
          configureTextureSampling(loadedTexture, rendererRef.current, {
            maxAnisotropy: 2,
            generateMipmaps: false,
          });

          // 修正从球体内部观察时的水平镜像；只修改纹理采样坐标，不修改素材文件。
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
            // ImageBitmap 不使用 Texture.flipY，显式翻转以匹配原 TextureLoader 的显示方向。
            imageOrientation: "flipY",
            // 不预乘透明通道；全景照片没有透明内容，保持原始 RGB 采样结果。
            premultiplyAlpha: "none",
            // 在浏览器解码阶段限制 GPU 版本的宽度，原始 public 文件不会被修改。
            resizeWidth: width,
            // 高度与宽度保持 2:1，避免等距柱状全景图发生纵向拉伸。
            resizeHeight: height,
            // 使用高质量缩放算法，换取更清晰的远处建筑细节。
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

        // 旧浏览器没有 createImageBitmap 时，保留原有的兼容路径。
        const loader = new TextureLoader();
        loader.load(option.url, finishLoading, undefined, handleLoadingError);
      });

      return texturePromise;
    },
    [],
  );

  /**
   * 卸载时取消转场 RAF，并释放当前、转场中以及等待释放的所有纹理。
   * 不保留缓存后，组件生命周期是 GPU 资源的最终兜底边界。
   */
  useEffect(() => {
    lifecycleIdRef.current += 1;
    mountedRef.current = true;
    const transitionOverlay = deepTransitionOverlayRef.current;
    // 该 Set 在整个组件生命周期内保持同一对象；先保存局部引用，卸载时不会直接读取变化中的 ref。
    const pendingTextureDisposals = pendingTextureDisposalsRef.current;

    return () => {
      mountedRef.current = false;
      lifecycleIdRef.current += 1;
      requestIdRef.current += 1;

      if (transitionFrameRef.current !== null) {
        cancelAnimationFrame(transitionFrameRef.current);
        transitionFrameRef.current = null;
      }

      // 卸载时恢复控制器和遮罩的可见状态，避免 StrictMode 重挂载复用到旧的 DOM/实例状态。
      if (controlsRef.current) {
        controlsRef.current.enabled = true;
      }
      updateDeepTransitionOverlay(transitionOverlay, 0);

      // Set 会按对象身份去重，避免同一张纹理同时出现在多个生命周期 ref 时重复 dispose。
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

  // 首次进入 VR 看房默认显示客厅，客厅素材作为整套房屋的浏览入口。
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
          // 首屏请求如果已经过期，当前页面不会接管这张新纹理，立即安排释放。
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

  // 浏览器通过 fullscreenchange 通知用户按 Esc 退出全屏等外部状态变化。
  useEffect(() => {
    const syncFullscreenState = (): void => {
      setIsFullscreen(document.fullscreenElement === viewerRef.current);
    };

    document.addEventListener("fullscreenchange", syncFullscreenState);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreenState);
    };
  }, []);

  /**
   * 重置当前已显示房间的浏览状态。
   * 相机、热点、自动旋转和方位读数必须一起重置，避免进入新房间后带入旧状态。
   * 房间切换时不会在点击瞬间调用本函数，而是在深入遮罩最深处调用，确保重置过程不可见。
   * @param roomId 要恢复视角的房间 ID；省略时使用当前已提交的房间。
   */
  const handleReset = useCallback(
    (roomId: TRoomId = currentRoomIdRef.current): void => {
      const currentRoom =
        ROOM_OPTIONS.find((option) => option.id === roomId) ?? DEFAULT_ROOM;

      applyRoomInitialView(controlsRef.current, currentRoom.initialView);
      setSelectedRoomId(null);
      setAutoRotate(false);

      // 应用配置后重新读取实际角度，保证界面读数和 OrbitControls 的归一化结果一致。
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

  /**
   * 首屏图片可能先于 OrbitControls 完成挂载，因此在纹理进入 ready 状态后再补一次初始视角。
   * 只针对默认客厅执行，后续房间由转场的 commitTargetRoom 直接应用各自配置。
   */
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

  /**
   * 执行“固定当前视角 → 完全遮住旧房间 → 原子替换纹理 → 揭开新房间”的转场。
   *
   * 目标纹理加载期间始终保留旧房间和当前 OrbitControls 状态；动画开始后也不会触碰
   * 相机。遮罩达到 100% 后先等待一帧，让浏览器确实绘制出全覆盖画面；随后只替换一个
   * 全景球的纹理并调用 handleReset，再保留一个完整帧给 React 提交和 WebGL 上传目标
   * 纹理。最后才开始揭开遮罩，因此不存在两个透明球体之间的颜色叠加或单帧空档。
   * 遮罩进度直接写入 DOM CSS 变量，动画过程中不会每帧触发 React 重渲染。
   *
   * @param nextTexture 即将显示的新房间纹理。
   * @param nextRoomId 新纹理对应的房间 ID。
   * @param requestId 本次切换的请求序号，用于忽略迟到结果。
   */
  const startTextureTransition = useCallback(
    (nextTexture: Texture, nextRoomId: TRoomId, requestId: number): void => {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        // 请求已经过期，目标纹理没有机会进入场景，不能把它遗留在 GPU 中。
        scheduleTextureDisposal(nextTexture);
        return;
      }

      const outgoingTexture = currentTextureRef.current;

      // 初始纹理加载失败后重试时没有可保留的旧画面，直接显示目标场景。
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

      // 目标纹理只暂存在 ref 中。遮罩完全覆盖前不调用 setTexture，旧全景球会始终原样显示。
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

      /**
       * 统一处理卸载或请求失效：只释放已经不属于当前场景的纹理。
       * 提交前 currentTexture 是旧纹理，提交后 currentTexture 是新纹理，这个判断两种阶段都适用。
       */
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

      /** 动画的每个阶段都先校验请求，避免迟到 RAF 提交已经过期的房间。 */
      const transitionIsCurrent = (): boolean =>
        mountedRef.current && requestId === requestIdRef.current;

      /** 揭开动画结束后恢复交互；此时场景中只剩目标纹理。 */
      const finishTransition = (): void => {
        transitionFrameRef.current = null;
        updateDeepTransitionOverlay(deepTransitionOverlayRef.current, 0);
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
        setIsSwitching(false);
        setTextureState("ready");
      };

      /** 后半段只降低遮罩深度，新球体保持完全不透明，不再参与材质交叉淡化。 */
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

      /**
       * 新纹理提交后的下一帧仍保持全遮罩。此帧结束时 WebGL 已有机会完成首次纹理上传，
       * 因此下一帧开始揭开时不会看到背景色或未初始化材质。
       */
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

      /**
       * 遮罩已经在上一帧完整显示，此时才替换单个球体的 map 并重置目标房间视角。
       * incoming ref 在成为 current 后立即清空，防止卸载清理阶段把同一纹理误判为待提交资源。
       */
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

      /** 前半段只逐渐加深遮罩，旧纹理和旧相机完全不变。 */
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

        // 保持 100% 遮罩并等待浏览器先绘制这一帧，下一帧才真正提交新场景。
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

  /**
   * 房间标签的统一切换入口。
   * 点击后立刻锁定导航并停止自动旋转，但保留当前相机的方位和距离；目标图片加载完成
   * 后才开始深入转场，目标视角重置延迟到遮罩最深处执行。
   * @param nextRoomId 用户选择的目标房间 ID。
   */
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

      // 若上一次流程留下了尚未提交的目标纹理，先释放它；当前正在展示的纹理必须保留。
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

      // 先清理可能残留的上一次遮罩，但绝不替换纹理或重置当前相机。
      updateDeepTransitionOverlay(deepTransitionOverlayRef.current, 0);

      // 关闭自动旋转并立即冻结控制器，防止加载期间的阻尼或用户拖拽改变当前视角。
      setAutoRotate(false);
      if (controlsRef.current) {
        controlsRef.current.enabled = false;
      }

      // activeRoomId 保持旧房间，直到遮罩最深处提交目标；这样热点不会提前切换。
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

          // 失败时回到上一个已显示房间，并保留当前纹理。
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

  // 点击三维标签或 2D 房间按钮时统一进入目标房间；转场过程中信息面板继续显示旧房间，
  // 目标提交后再由 handleReset 清除旧选中态。
  const handleRoomLabelClick = useCallback(
    (roomId: TRoomId): void => {
      // Canvas 中的 mesh 仍可能收到指针事件，切换期间也要在逻辑层拦截它。
      if (isSwitching) return;

      handleRoomChange(roomId);
    },
    [handleRoomChange, isSwitching],
  );

  const activeRoom =
    ROOM_OPTIONS.find((option) => option.id === activeRoomId) ?? DEFAULT_ROOM;
  // 热点和房间基本信息来自同一个对象；不会把其他房间的标签带入当前画面。
  const activeRoomHotspots = activeRoom.hotspots;
  // 只把相机前半球的热点交给 Html；转到门洞方向时它们会随 heading 自动重新进入数组。
  const visibleActiveRoomHotspots = activeRoomHotspots.filter((hotspot) =>
    isHotspotInFrontHemisphere(hotspot.position, heading),
  );
  // 直接从房间配置中查找选中项，保证 2D 房间列表和 3D 热点使用同一份文案。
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
      // 浏览器策略拒绝全屏时维持普通视图，不产生未处理的 Promise rejection。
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
        {/*
         * Canvas 参数说明：camera 的 position/fov/near/far 决定全景观察范围；
         * dpr={[1,1.75]} 限制高 DPI 屏幕的绘制分辨率；
         * gl 的 antialias、alpha、powerPreference 决定 WebGL 渲染器能力；
         * onCreated 保存 renderer，fallback 负责 WebGL 不可用时的用户提示。
         */}
        <Canvas events={createCanvasEvents}
          className={styles.canvas}
          camera={{
            // 相机位于球体中心附近，z 使用 CAMERA_DISTANCE，默认朝向 -Z。
            position: [0, 0, CAMERA_DISTANCE],
            // 76° 视野在沉浸感和边缘变形之间取平衡。
            fov: 76,
            // near 很小，避免相机位于球体内部时裁剪掉内壁。
            near: 0.001,
            // far 使用球体直径，保证球面内壁始终处在相机可见范围。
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
            // 公共 renderer 工具设置 sRGB 输出，和房屋全景纹理的颜色空间保持一致。
            configureRenderer(gl);
          }}
          onPointerMissed={() => setSelectedRoomId(null)}
        >
          {/* attach=background 将 args[0] 设置为场景背景色，纹理未就绪时也能保持深色画面。 */}
          <color attach="background" args={["#07111f"]} />

          {/*
           * 观察者位于球体内部，BackSide 才能看到球面内壁。
           * 场景始终只有一个不透明球体：加载和遮罩阶段继续显示旧 map，完全遮住后才把
           * material.map 原子替换为目标纹理。球体和材质不通过 key 重建，可避免提交之间
           * 出现没有可绘制球面的单帧空档。
           */}
          <mesh
            rotation={[0, PANORAMA_ROTATION_Y, 0]}
            frustumCulled={false}
          >
            {/* 几何体在整个页面生命周期内复用，切换房间不会重新创建球体顶点。 */}
            <sphereGeometry
              args={[PANORAMA_RADIUS, ...PANORAMA_SPHERE_SEGMENTS]}
            />
            {/*
             * 没有 texture 时显示占位色；有纹理时只更新 map。
             * transparent=false、opacity=1 和 depthWrite=true 保证不存在透明混合造成的亮度跳变。
            */}
            <meshBasicMaterial
              // 只在“无贴图/有贴图”着色器结构变化时重建；房间之间切换不会改变这个 key。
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

          {/*
           * OrbitControls 只允许球心旋转：enablePan/enableZoom=false 禁止平移缩放；
           * enableDamping 和 dampingFactor=0.08 提供惯性；rotateSpeed=-0.32 匹配拖拽方向；
           * autoRotate/autoRotateSpeed 控制自动旋转；极角上下限防止翻到球体极点；
           * target=[0,0,0] 固定旋转中心；转场期间 enabled=false，连阻尼更新也会被暂停；
           * onChange 将弧度转换成整数方位。
           */}
          <OrbitControls
            ref={(instance) => {
              controlsRef.current = instance;
            }}
            makeDefault
            enablePan={false}
            enableZoom={false}
            // 切换期间完全冻结控制器，避免拖拽、自动旋转或阻尼改变旧房间视角。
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

              // 只有方位整数值变化时才更新 DOM 读数，降低拖拽时的重渲染压力。
              if (nextHeading !== headingValueRef.current) {
                headingValueRef.current = nextHeading;
                setHeading(nextHeading);
              }
            }}
          />

          {/*
           * 三维标签直接写在当前组件内，不拆分子组件。
           * activeRoomHotspots 已经是当前房间对象中的独立配置，这里不再按目标房间做全局过滤。
           * Billboard 保证标签正对镜头，Html 提供键盘可操作的真实 button。
           */}
          {!isSwitching ? (
            /*
             * 房间 ID 作为热点层的 key，而不是只把目标房间 ID 作为单个标签的 key：
             * 切换到卫生间时，卫生间和主卧可能与上一个房间复用相同的 hotspot.id。
             * 如果继续复用旧的 Billboard/Html 实例，Html 的 DOM 投影要等下一次相机变化
             * 才可能刷新，于是会出现“全景已经换了，旧标签拖动后才消失”的滞后现象。
             * 给整层加命名空间 key，能够在 activeRoomId 提交时同步卸载旧 HTML 节点，
             * 再挂载新房间的标签；不会改变相机位置，也不会影响深入转场。
             */
            <group key={`hotspots-${activeRoomId}`}>
              {visibleActiveRoomHotspots.map((hotspot) => {
                const active = hotspot.id === selectedRoomId;
                const hotspotStyle: IRoomStyle = {
                  "--room-accent": hotspot.accent,
                };

                // position 是球体内部坐标，follow=true 让标签始终面向相机。
                return (
                  <Billboard
                    key={`${activeRoomId}-${hotspot.id}`}
                    position={hotspot.position}
                    follow
                  >
                    {/* distanceFactor=8 控制 HTML 标签随镜头距离缩放，position 把文字放到圆点上方。 */}
                    <Html center distanceFactor={8} position={[0, 0.55, 0]}>
                      <button
                        type="button"
                        className={
                          styles.hotspotButton +
                          (active ? " " + styles.hotspotButtonActive : "")
                        }
                        style={hotspotStyle}
                        // 显式记录“来源房间”和“目标房间”，便于自动化检查标签没有跨房间复用。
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
                          // Enter/Space 的 click 没有指针移动，detail=0 时始终允许正常进入房间。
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

        {/* 暗角只提升面板文字对比度，不拦截 Canvas 的拖拽事件。 */}
        <div className={styles.vignette} aria-hidden="true" />

        {/*
         * 深入遮罩位于 Canvas 和 UI 面板之间：它只遮住全景画面，不影响顶部状态、房间导航
         * 和底部控制栏。RAF 通过 CSS 自定义变量更新 opacity/scale/blur；完全覆盖后会等待
         * 一个已绘制帧，再替换纹理和重置相机，并继续保留安全帧给 WebGL 上传目标纹理。
         * 用户因此看不到相机从旧角度跳到新角度，也不会看到材质切换产生的空白帧。
         */}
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

      {/*
       * 房间导航同时提供 2D 标签入口，和 Canvas 中的 3D 标签形成互补。
       * 这样用户即使没有第一时间找到球面热点，也能通过明确的房间列表继续浏览。
       */}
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
                {/* 使用轻量文字占位，避免导航面板重复解码五张超大原图。 */}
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
            ? "正在保持当前视角加载，并深入进入新房间…"
            : "点击其他房间后会先深入转场，进入新房间时恢复它的初始视角。"}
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
