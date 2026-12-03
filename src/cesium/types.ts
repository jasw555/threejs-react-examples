export interface ExampleAction {
  label: string;
  run: () => void;
}

/** 控件初始值与场景初始参数必须一致；onChange 接收以 unit 表示的界面数值。 */
export interface ExampleSlider {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  onChange: (value: number) => void;
}

/**
 * 一次场景挂载的资源所有权边界。实体/批次加入 Viewer 后由其集合管理，
 * 自建监听器、Blob URL、外部 Material 仍需在 dispose 中主动释放。
 * 异步 setup 可能晚于路由退出才返回，因此 dispose 必须幂等，并支持 Viewer 已销毁。
 */
export interface ExampleSession {
  actions?: ExampleAction[];
  sliders?: ExampleSlider[];
  chart?: ExampleChart;
  dispose?: () => void;
}

/** 图表是不可变的采样快照；例如剖面线为显示抬高时，图表仍保存真实采样高程。 */
export interface ExampleChart {
  title: string;
  xLabel: string;
  yLabel: string;
  points: { x: number; y: number }[];
}

export interface CesiumExample {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
}
