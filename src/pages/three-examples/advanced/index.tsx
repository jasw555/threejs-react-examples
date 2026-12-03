import type { ExperimentProps } from "../types";
import { AnimationExample } from "./AnimationExample";
import { ClippingExample } from "./ClippingExample";
import { CurvesExample } from "./CurvesExample";
import { ModelLoaderExample } from "./ModelLoaderExample";
import { ParticlesExample } from "./ParticlesExample";
import { RenderTargetExample } from "./RenderTargetExample";
import { TexturesExample } from "./TexturesExample";
import { SpritesExample } from "./SpritesExample";
import { LodExample } from "./LodExample";
import { MorphExample } from "./MorphExample";
import { InstancedPickingExample } from "./InstancedPickingExample";

export function AdvancedExample({ id, onReset }: ExperimentProps): React.JSX.Element {
  // 上层入口已校验目录；这里保持明确分派，新增目录却漏接组件时主动报错，不展示错误示例。
  switch (id) {
    case "model-loader": return <ModelLoaderExample onReset={onReset} />;
    case "animation": return <AnimationExample onReset={onReset} />;
    case "particles": return <ParticlesExample onReset={onReset} />;
    case "curves": return <CurvesExample onReset={onReset} />;
    case "clipping": return <ClippingExample onReset={onReset} />;
    case "render-target": return <RenderTargetExample onReset={onReset} />;
    case "textures": return <TexturesExample onReset={onReset} />;
    case "sprites": return <SpritesExample onReset={onReset} />;
    case "lod": return <LodExample onReset={onReset} />;
    case "morph": return <MorphExample onReset={onReset} />;
    case "instanced-picking": return <InstancedPickingExample onReset={onReset} />;
    default: throw new Error(`未实现的 Three.js 进阶示例：${id}`);
  }
}
