import { Cartesian3, Cartographic, Color, CustomDataSource, Math as CesiumMath, PolygonHierarchy, Rectangle, ScreenSpaceEventHandler, ScreenSpaceEventType } from "cesium";
import type { Viewer } from "cesium";
import { convexPolygon, createGeoJsonDraft, exportGeoJsonDraft } from "../dataGeoJson";
import type { GeoCoordinate } from "../dataGeoJson";
import type { ExampleSession } from "../types";

/**
 * 将用户点击写入一份独立草稿，再重绘点、线、面的少量实体；导出直接读取当前草稿。
 * 面编辑取局部凸包而不按点击顺序连边，适合展示交互编辑流程，并避免任意点击造成自交。
 */
export async function setupGeoJsonExport(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  const source = new CustomDataSource("可编辑合成 GeoJSON");
  await viewer.dataSources.add(source);
  if (viewer.isDestroyed()) return {};
  let disposed = false;
  let mode: "point" | "line" | "polygon" = "point";
  let draft = createGeoJsonDraft();
  const downloads = new Map<string, number>();
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const toWorld = ([longitude, latitude]: GeoCoordinate): Cartesian3 => Cartesian3.fromDegrees(longitude, latitude, 2000);
  const draw = (): void => {
    if (!active()) return;
    source.entities.removeAll();
    source.entities.add({ name: "编辑点", position: toWorld(draft.point), point: { pixelSize: 13, color: Color.YELLOW, outlineColor: Color.WHITE, outlineWidth: 2 } });
    source.entities.add({ name: "编辑线", polyline: { positions: draft.line.map(toWorld), width: 4, material: Color.CYAN } });
    source.entities.add({ name: "编辑面", polygon: { hierarchy: new PolygonHierarchy(convexPolygon(draft.polygon).map(toWorld)), height: 1000, material: Color.ORANGE.withAlpha(0.5) } });
    viewer.scene.requestRender();
  };
  const handler = new ScreenSpaceEventHandler(viewer.canvas);
  handler.setInputAction((event: ScreenSpaceEventHandler.PositionedEvent): void => {
    if (!active()) return;
    const position = viewer.camera.pickEllipsoid(event.position, viewer.scene.globe.ellipsoid);
    if (!position) return;
    const coordinate = Cartographic.fromCartesian(position);
    const next: GeoCoordinate = [CesiumMath.toDegrees(coordinate.longitude), CesiumMath.toDegrees(coordinate.latitude)];
    if (mode === "point") draft.point = next;
    else if (mode === "line") draft.line.push(next);
    else draft.polygon = convexPolygon([...draft.polygon, next]);
    draw();
    report(`已编辑${mode === "point" ? "点位置" : mode === "line" ? "线顶点" : "面范围"}：${next[0].toFixed(4)}°, ${next[1].toFixed(4)}°。导出包含当前点、线、面全部数据。`);
  }, ScreenSpaceEventType.LEFT_CLICK);
  const setMode = (next: typeof mode): void => {
    mode = next;
    report(next === "point" ? "点击地球移动黄色点。初始数据为合成演示数据。" : next === "line" ? "点击地球追加青色线顶点。" : "点击地球扩展橙色面的凸包范围，自动避免多边形自交。");
  };
  draw();
  viewer.camera.setView({ destination: Rectangle.fromDegrees(113.4, 29.9, 114.9, 31.1) });
  setMode("point");
  return {
    actions: [
      { label: "编辑点", run: (): void => { if (active()) setMode("point"); } },
      { label: "编辑线", run: (): void => { if (active()) setMode("line"); } },
      { label: "编辑面", run: (): void => { if (active()) setMode("polygon"); } },
      { label: "导出 GeoJSON", run: (): void => {
        if (!active()) return;
        const url = URL.createObjectURL(new Blob([JSON.stringify(exportGeoJsonDraft(draft), null, 2)], { type: "application/geo+json" }));
        const link = document.createElement("a");
        link.href = url; link.download = "cesium-edited-demo.geojson";
        document.body.append(link); link.click(); link.remove();
        // 点击后延迟撤销 Blob URL，给浏览器下载流程读取数据的机会；退出则立即清理剩余任务。
        downloads.set(url, window.setTimeout((): void => { URL.revokeObjectURL(url); downloads.delete(url); }, 1000));
        report("已导出当前点、线、面为 WGS84 GeoJSON 文件；多边形外环已闭合。");
      } },
      { label: "恢复合成数据", run: (): void => {
        if (!active()) return;
        draft = createGeoJsonDraft(); draw();
        report("已恢复初始合成点、线、面；当前导出内容与画面一致。");
      } },
    ],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      handler.destroy();
      for (const [url, timer] of downloads) { window.clearTimeout(timer); URL.revokeObjectURL(url); }
      downloads.clear();
      if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    },
  };
}
