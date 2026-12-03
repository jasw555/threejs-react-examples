import { CITY_BUILDINGS, CITY_ROADS } from "@/cesium/digitalCityData";
import styles from "./index.module.scss";

export function DigitalCityOverview(): React.JSX.Element {
  const occupied = Math.round(CITY_BUILDINGS.reduce((total: number, building): number => total + building.occupancy, 0) / CITY_BUILDINGS.length);
  const alerts = CITY_BUILDINGS.filter((building): boolean => building.alert).length;
  return <aside className={styles.cityOverview} aria-label="数字孪生城区概览">
    <div className={styles.cityCaption}><span>星港 · 城区概览</span><small>合成数据演示</small></div>
    <dl>
      <div><dt>场景建筑</dt><dd>{CITY_BUILDINGS.length}<small>栋</small></dd></div>
      <div><dt>道路区段</dt><dd>{CITY_ROADS.length}<small>段</small></dd></div>
      <div><dt>平均入驻率</dt><dd>{occupied}<small>%</small></dd></div>
      <div className={styles.cityAlert}><dt>模拟告警</dt><dd>{alerts}<small>处</small></dd></div>
    </dl>
    <p><i /> 城市建筑 <i /> 流动交通 <i /> 河道水面</p>
  </aside>;
}
