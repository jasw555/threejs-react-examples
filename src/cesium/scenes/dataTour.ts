import { BoundingSphere, Cartesian3, Color, CustomDataSource, HeadingPitchRange, Matrix4 } from "cesium";
import type { Viewer } from "cesium";
import { DEMO_CITIES } from "../sampleData";
import type { ExampleSession } from "../types";

/**
 * 相机飞行完成后停留再前往下一站；飞行、停留定时器与用户操作共用一代任务标识。
 * 暂停、下一站和退出先使旧代失效，防止迟到的 complete/cancel 回调重新启动漫游。
 */
export async function setupCameraTour(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  const source = new CustomDataSource("演示漫游站点");
  for (const city of DEMO_CITIES) source.entities.add({
    position: Cartesian3.fromDegrees(city.longitude, city.latitude, 4000),
    point: { pixelSize: 10, color: Color.AQUAMARINE }, label: { text: city.name, font: "15px sans-serif", showBackground: true },
  });
  await viewer.dataSources.add(source);
  if (viewer.isDestroyed()) return {};
  let disposed = false;
  let running = false;
  let index = 0;
  let duration = 4;
  let generation = 0;
  let timer: number | undefined;
  const active = (): boolean => !disposed && !viewer.isDestroyed();
  const cancel = (): void => {
    // 必须先递增标识再 cancelFlight，因为 Cesium 可能同步调用该飞行的 cancel 回调。
    generation += 1;
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
    if (!viewer.isDestroyed()) viewer.camera.cancelFlight();
  };
  const fly = (): void => {
    if (!active()) return;
    const token = ++generation;
    const city = DEMO_CITIES[index];
    report(`相机漫游 ${index + 1}/${DEMO_CITIES.length}：${city.name}。这是预设演示路线。`);
    viewer.camera.flyToBoundingSphere(new BoundingSphere(Cartesian3.fromDegrees(city.longitude, city.latitude), 20_000), {
      duration, offset: new HeadingPitchRange(index * 0.35, -0.8, 180_000),
      complete: (): void => {
        if (!active() || token !== generation) return;
        report(`已到达${city.name}。${running ? "停留后自动前往下一站。" : "漫游暂停，可点击开始继续。"}`);
        if (running) timer = window.setTimeout((): void => {
          // 即使定时器已进入任务队列，也不能让取消前的停留任务推进新一代路线。
          if (!active() || !running || token !== generation) return;
          timer = undefined;
          index = (index + 1) % DEMO_CITIES.length;
          fly();
        }, 1600);
      },
      cancel: (): void => {
        if (!active() || token !== generation) return;
        running = false;
        report("相机飞行已被手动操作中断；点击开始可继续当前站。");
      },
    });
  };
  const reset = (): void => {
    if (!active()) return;
    running = false;
    cancel();
    index = 0;
    viewer.camera.lookAt(Cartesian3.fromDegrees(DEMO_CITIES[0].longitude, DEMO_CITIES[0].latitude), new HeadingPitchRange(0, -0.8, 180_000));
    viewer.camera.lookAtTransform(Matrix4.IDENTITY);
    report("演示漫游包含武汉、北京、上海、广州、成都、西安；点击开始按顺序巡游。");
  };
  reset();
  return {
    actions: [
      { label: "开始 / 暂停漫游", run: (): void => {
        if (!active()) return;
        running = !running;
        cancel();
        if (running) fly(); else report("自动漫游已暂停，相机停在当前位置。");
      } },
      { label: "下一站", run: (): void => { if (active()) { cancel(); index = (index + 1) % DEMO_CITIES.length; fly(); } } },
      { label: "重置漫游", run: reset },
    ],
    sliders: [{ id: "tour-duration", label: "单站飞行时间", min: 1, max: 10, step: 0.5, value: duration, unit: "s", onChange: (value: number): void => { duration = value; } }],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      running = false;
      cancel();
      if (!viewer.isDestroyed()) viewer.dataSources.remove(source, true);
    },
  };
}
