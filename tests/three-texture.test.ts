import assert from "node:assert/strict";
import test from "node:test";
import { LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Texture } from "three";
import { configureTextureSampling, disposeTexture } from "../src/three/texture.ts";

test("普通照片使用已生成的 mip 层，VR 关闭 mipmap 时保持线性采样", (): void => {
  const photo = configureTextureSampling(new Texture(), null);
  assert.equal(photo.colorSpace, SRGBColorSpace);
  assert.equal(photo.minFilter, LinearMipmapLinearFilter);
  assert.equal(photo.magFilter, LinearFilter);
  assert.equal(photo.generateMipmaps, true);
  const panorama = configureTextureSampling(new Texture(), null, { generateMipmaps: false });
  assert.equal(panorama.minFilter, LinearFilter);
  assert.equal(panorama.generateMipmaps, false);
  // 再次配置时，省略选项不能偷偷恢复调用方已经关闭的 mipmap。
  configureTextureSampling(panorama, null);
  assert.equal(panorama.minFilter, LinearFilter);
  photo.dispose();
  panorama.dispose();
});

test("纹理释放同时通知 GPU 清理并关闭可释放的图片解码资源", (): void => {
  const texture = new Texture();
  let bitmapClosed = false;
  let disposed = false;
  texture.image = { close: (): void => { bitmapClosed = true; } };
  texture.addEventListener("dispose", (): void => { disposed = true; });
  disposeTexture(texture);
  assert.equal(disposed, true);
  assert.equal(bitmapClosed, true);
  // 普通图片没有 close，仍可安全释放纹理。
  const ordinaryImage = new Texture();
  ordinaryImage.image = { width: 8, height: 4 };
  assert.doesNotThrow((): void => disposeTexture(ordinaryImage));
});
