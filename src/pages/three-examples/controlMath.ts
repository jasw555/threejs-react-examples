/** 按步长保留显示精度，例如 0.005 步长必须能区分 0.035 与 0.04。 */
export function formatControlValue(value: number, step: number): string {
  // 科学记数法也按真实小数位计算；上限防止调用方意外传入极小步长造成超长文本。
  const [coefficient, exponent = "0"] = String(step).toLowerCase().split("e");
  const fractionDigits = coefficient.split(".")[1]?.length ?? 0;
  const precision = Math.min(10, Math.max(0, fractionDigits - Number(exponent)));
  return Number(value.toFixed(precision)).toString();
}
