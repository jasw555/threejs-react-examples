export interface MapPoint {
  id: string;
  name: string;
  city: string;
  /** 与 public/china.json 的省级 adcode 对应。 */
  provinceCode: string;
  longitude: number;
  latitude: number;
  status: "normal" | "warning";
  deviceCount: number;
  description: string;
}

const DEMO_DESCRIPTION = "合成演示点：设备数量与运行状态均为模拟数据，仅用于地图撒点和信息查看，不代表真实业务情况。";

/** 城市坐标用于地理定位，所有设备数量与状态均为合成演示数据。 */
export const MAP_POINTS: readonly MapPoint[] = [
  { id: "beijing", name: "北京示例点", city: "北京", provinceCode: "110000", longitude: 116.4074, latitude: 39.9042, status: "normal", deviceCount: 152, description: DEMO_DESCRIPTION },
  { id: "shanghai", name: "上海示例点", city: "上海", provinceCode: "310000", longitude: 121.4737, latitude: 31.2304, status: "normal", deviceCount: 226, description: DEMO_DESCRIPTION },
  { id: "guangzhou", name: "广州示例点", city: "广州", provinceCode: "440000", longitude: 113.2644, latitude: 23.1291, status: "warning", deviceCount: 184, description: DEMO_DESCRIPTION },
  { id: "wuhan", name: "武汉示例点", city: "武汉", provinceCode: "420000", longitude: 114.3054, latitude: 30.5931, status: "normal", deviceCount: 96, description: DEMO_DESCRIPTION },
  { id: "chengdu", name: "成都示例点", city: "成都", provinceCode: "510000", longitude: 104.0665, latitude: 30.5723, status: "normal", deviceCount: 128, description: DEMO_DESCRIPTION },
  { id: "xian", name: "西安示例点", city: "西安", provinceCode: "610000", longitude: 108.9398, latitude: 34.3416, status: "warning", deviceCount: 74, description: DEMO_DESCRIPTION },
  { id: "hangzhou", name: "杭州示例点", city: "杭州", provinceCode: "330000", longitude: 120.1551, latitude: 30.2741, status: "normal", deviceCount: 118, description: DEMO_DESCRIPTION },
  { id: "zhengzhou", name: "郑州示例点", city: "郑州", provinceCode: "410000", longitude: 113.6254, latitude: 34.7466, status: "normal", deviceCount: 82, description: DEMO_DESCRIPTION },
  { id: "shenyang", name: "沈阳示例点", city: "沈阳", provinceCode: "210000", longitude: 123.4315, latitude: 41.8057, status: "normal", deviceCount: 66, description: DEMO_DESCRIPTION },
  { id: "kunming", name: "昆明示例点", city: "昆明", provinceCode: "530000", longitude: 102.8329, latitude: 24.8801, status: "warning", deviceCount: 54, description: DEMO_DESCRIPTION },
  { id: "urumqi", name: "乌鲁木齐示例点", city: "乌鲁木齐", provinceCode: "650000", longitude: 87.6168, latitude: 43.8256, status: "normal", deviceCount: 43, description: DEMO_DESCRIPTION },
  { id: "lhasa", name: "拉萨示例点", city: "拉萨", provinceCode: "540000", longitude: 91.1409, latitude: 29.6456, status: "normal", deviceCount: 31, description: DEMO_DESCRIPTION },
];
