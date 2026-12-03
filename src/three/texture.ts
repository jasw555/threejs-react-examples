import {
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  type Texture,
  type WebGLRenderer,
} from "three";

/** 纹理采样配置；页面可以只调整各向异性上限或是否生成 mipmap。 */
export interface ITextureSamplingOptions {
  /** 设备各向异性过滤的上限，数值越高斜视纹理越清晰，但采样成本也越高。 */
  maxAnisotropy?: number;
  /** 是否生成 mipmap；大尺寸 VR 纹理通常关闭以减少显存副本。 */
  generateMipmaps?: boolean;
}

/**
 * 计算设备实际使用的各向异性过滤等级。
 *
 * renderer 可能还没有创建，因此空值时返回 1；无论设备返回什么值，最终结果都会被限制
 * 在 [1, limit]，避免移动端因为一个 Demo 使用过高的纹理采样等级。
 *
 * @param renderer 当前 WebGLRenderer，可能为空。
 * @param limit 页面允许的最大各向异性等级。
 * @returns 可直接写入 Texture.anisotropy 的安全整数值。
 */
export function getClampedAnisotropy(
  renderer: WebGLRenderer | null,
  limit: number,
): number {
  const safeLimit = Math.max(1, Math.floor(limit));
  const deviceLimit = renderer?.capabilities.getMaxAnisotropy() ?? 1;
  return Math.min(safeLimit, Math.max(1, deviceLimit));
}

/**
 * 为照片类纹理应用项目统一的颜色空间和线性采样配置。
 * 页面仍可在调用后继续设置 wrap、repeat、offset 等贴图专属参数。
 *
 * @param texture 要配置的 Three.js 纹理。
 * @param renderer 用于读取设备采样能力的渲染器，可为空。
 * @param options 各向异性上限和 mipmap 开关；省略时上限为 4，保留 Three.js 默认 mipmap 行为。
 * @returns 配置完成后的同一个纹理对象，方便串接到 Promise.then。
 */
export function configureTextureSampling(
  texture: Texture,
  renderer: WebGLRenderer | null,
  options: ITextureSamplingOptions = {},
): Texture {
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.anisotropy = getClampedAnisotropy(
    renderer,
    options.maxAnisotropy ?? 4,
  );

  if (options.generateMipmaps !== undefined) {
    texture.generateMipmaps = options.generateMipmaps;
  }

  // 开启 mipmap 时必须选择会读取 mip 层的缩小过滤器，否则多分配约 1/3 显存却
  // 不会改善远处纹理的闪烁。VR 主动关闭 mipmap，则保持无需 mip 层的 LinearFilter。
  texture.minFilter = texture.generateMipmaps ? LinearMipmapLinearFilter : LinearFilter;

  texture.needsUpdate = true;
  return texture;
}

/** ImageBitmap 等解码对象可能提供 close 方法，但普通 HTMLImageElement 没有该方法。 */
function isClosableImage(value: unknown): value is { close: () => void } {
  return (
    typeof value === "object" &&
    value !== null &&
    "close" in value &&
    typeof value.close === "function"
  );
}

/**
 * 释放 Three.js 纹理及其可能持有的 ImageBitmap。
 *
 * Texture.dispose 只释放 Three.js/GPU 侧资源，不会自动关闭 ImageBitmap；两步都执行可以
 * 避免 VR 看房连续切换后浏览器解码内存和 GPU 显存同时增长。
 *
 * @param texture 不再需要的纹理对象。
 */
export function disposeTexture(texture: Texture): void {
  const image: unknown = texture.image;
  texture.dispose();

  if (isClosableImage(image)) {
    image.close();
  }
}
