import { SRGBColorSpace, type WebGLRenderer } from "three";

export function configureRenderer(renderer: WebGLRenderer): void {
  renderer.outputColorSpace = SRGBColorSpace;
}
