import { lazy, Suspense, useState } from "react";
import { useParams } from "react-router-dom";
import { ADVANCED_EXPERIMENT_IDS, BASIC_EXPERIMENT_IDS, EXTENDED_EXPERIMENT_IDS } from "@/three/examples";
import NotFound from "@/pages/errors/NotFound";
import { BasicExample } from "./basic/BasicExample";

const AdvancedExample = lazy(() => import("./advanced").then((module) => ({ default: module.AdvancedExample })));
const ExtendedExample = lazy(() => import("./extended").then((module) => ({ default: module.ExtendedExample })));

export default function ThreeExamplesPage(): React.JSX.Element {
  const { exampleId } = useParams<{ exampleId: string }>();
  const [revision, setRevision] = useState(0);
  if (!exampleId || ![...BASIC_EXPERIMENT_IDS, ...ADVANCED_EXPERIMENT_IDS, ...EXTENDED_EXPERIMENT_IDS].includes(exampleId)) return <NotFound />;
  const props = { id: exampleId, onReset: (): void => setRevision((value: number): number => value + 1) };
  // key 同时包含路由和重置版本：重置不仅回填滑块，还完整卸载场景，触发所有资源清理。
  // 较重的进阶/扩展模块在首次进入对应分组时加载，原有八个页面仍走各自路由。
  return <Suspense fallback={<p role="status">正在加载 Three.js 示例…</p>}>{BASIC_EXPERIMENT_IDS.includes(exampleId) ? <BasicExample key={`${exampleId}-${revision}`} {...props} /> : ADVANCED_EXPERIMENT_IDS.includes(exampleId) ? <AdvancedExample key={`${exampleId}-${revision}`} {...props} /> : <ExtendedExample key={`${exampleId}-${revision}`} {...props} />}</Suspense>;
}
