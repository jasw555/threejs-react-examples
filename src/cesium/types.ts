export interface ExampleAction {
  label: string;
  run: () => void;
}

/** value 和 onChange 的值使用同一展示单位。 */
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

/** 场景退出时由 dispose 解除监听、回收 Blob URL 和自建材质。异步初始化可能迟到，清理需兼容重复调用和已销毁的 Viewer。 */
export interface ExampleSession {
  actions?: ExampleAction[];
  sliders?: ExampleSlider[];
  chart?: ExampleChart;
  dispose?: () => void;
}

/** 图表使用采样原值，三维剖线的显示偏移另算。 */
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
