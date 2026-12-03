/** 分派层接受目录标识；重置回调由页面统一改变 React key。 */
export interface ExperimentProps { id: string; onReset: () => void }
/** 具体场景不需要知道路由，只负责自己的控制状态与资源生命周期。 */
export interface ExamplePageProps { onReset: () => void }
