import { Cartesian3, Cartographic, Color, CustomDataSource, HeadingPitchRange, Math as CesiumMath, Matrix4, ScreenSpaceEventHandler, ScreenSpaceEventType } from "cesium";
import type { Viewer } from "cesium";
import { convertLocalOffset } from "../dataCoordinates";
import type { ExampleSession } from "../types";

/**
 * 用可点击原点展示 WGS84 → ECEF → ENU 的关系，坐标轴与示例点共用同一个局部矩阵。
 * 点击采用 pickEllipsoid，不依赖深度缓冲或在线地形；本示例的原点高程固定为椭球面 0 米。
 */
export async function setupCoordinateScene(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  const source = new CustomDataSource("局部坐标转换演示");
  await viewer.dataSources.add(source);
  if (viewer.isDestroyed()) return {};
  let disposed = false;
  let longitude = 114.3;
  let latitude = 30.6;
  let distance = 12_000;
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const draw = (focus: boolean): void => {
    if (!active()) return;
    source.entities.removeAll();
    const offset = new Cartesian3(distance, distance * 0.7, distance * 0.45);
    const result = convertLocalOffset(longitude, latitude, offset);
    const axes = [
      { name: "东 E", endpoint: new Cartesian3(30_000, 0, 0), color: Color.ORANGERED },
      { name: "北 N", endpoint: new Cartesian3(0, 30_000, 0), color: Color.LIME },
      { name: "上 U", endpoint: new Cartesian3(0, 0, 30_000), color: Color.DEEPSKYBLUE },
    ];
    for (const axis of axes) {
      const endpoint = Matrix4.multiplyByPoint(result.transform, axis.endpoint, new Cartesian3());
      source.entities.add({ position: endpoint, label: { text: axis.name, font: "15px sans-serif", showBackground: true }, polyline: { positions: [result.origin, endpoint], width: 4, material: axis.color } });
    }
    source.entities.add({ position: result.world, point: { pixelSize: 13, color: Color.YELLOW, outlineColor: Color.WHITE, outlineWidth: 2 }, polyline: { positions: [result.origin, result.world], width: 2, material: Color.WHITE }, label: { text: "转换后的示例点", font: "13px sans-serif", showBackground: true } });
    if (focus) {
      viewer.camera.lookAt(result.origin, new HeadingPitchRange(0.4, -0.6, 100_000));
      viewer.camera.lookAtTransform(Matrix4.IDENTITY);
    }
    // 往返误差使用米作为单位；界面展示科学计数法，能观察浮点误差而非四舍五入成 0。
    const error = Cartesian3.distance(offset, result.roundTrip);
    const geographic = Cartographic.fromCartesian(result.world);
    report(`原点 ${longitude.toFixed(4)}°, ${latitude.toFixed(4)}°；示例点 ${CesiumMath.toDegrees(geographic.longitude).toFixed(4)}°, ${CesiumMath.toDegrees(geographic.latitude).toFixed(4)}°, 高 ${geographic.height.toFixed(0)} m；ECEF (${result.world.x.toFixed(1)}, ${result.world.y.toFixed(1)}, ${result.world.z.toFixed(1)}) m；ENU (${offset.x.toFixed(0)}, ${offset.y.toFixed(0)}, ${offset.z.toFixed(0)}) m；往返误差 ${error.toExponential(1)} m。点击地球可换原点。`);
    viewer.scene.requestRender();
  };
  const handler = new ScreenSpaceEventHandler(viewer.canvas);
  handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent): void => {
    if (!active()) return;
    const position = viewer.camera.pickEllipsoid(event.position, viewer.scene.globe.ellipsoid);
    if (!position) return;
    const cartographic = Cartographic.fromCartesian(position);
    longitude = CesiumMath.toDegrees(cartographic.longitude);
    latitude = CesiumMath.toDegrees(cartographic.latitude);
    draw(true);
  }, ScreenSpaceEventType.LEFT_CLICK);
  draw(true);
  return {
    actions: [
      { label: "原点定位武汉", run: (): void => { longitude = 114.3; latitude = 30.6; draw(true); } },
      { label: "原点定位北京", run: (): void => { longitude = 116.4; latitude = 39.9; draw(true); } },
      { label: "重新定位坐标轴", run: (): void => { draw(true); } },
    ],
    sliders: [{ id: "coordinate-offset", label: "示例点东向偏移", min: 2000, max: 25_000, step: 1000, value: distance, unit: "m", onChange: (value: number): void => { distance = value; draw(false); } }],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      handler.destroy();
      if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    },
  };
}
