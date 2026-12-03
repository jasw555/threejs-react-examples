import {
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  type Texture,
  type WebGLRenderer,
} from "three";

export interface ITextureSamplingOptions {
  maxAnisotropy?: number;
  /** 大幅全景照片可关闭 mipmap 以节省显存。 */
  generateMipmaps?: boolean;
}

export function getClampedAnisotropy(
  renderer: WebGLRenderer | null,
  limit: number,
): number {
  const safeLimit = Math.max(1, Math.floor(limit));
  const deviceLimit = renderer?.capabilities.getMaxAnisotropy() ?? 1;
  return Math.min(safeLimit, Math.max(1, deviceLimit));
}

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

  // 开启 mipmap 时，缩小过滤器也要使用 mip 层。
  texture.minFilter = texture.generateMipmaps ? LinearMipmapLinearFilter : LinearFilter;

  texture.needsUpdate = true;
  return texture;
}

function isClosableImage(value: unknown): value is { close: () => void } {
  return (
    typeof value === "object" &&
    value !== null &&
    "close" in value &&
    typeof value.close === "function"
  );
}

/** Texture.dispose() 释放 GPU 纹理，ImageBitmap 的解码内存还需单独 close()。 */
export function disposeTexture(texture: Texture): void {
  const image: unknown = texture.image;
  texture.dispose();

  if (isClosableImage(image)) {
    image.close();
  }
}
