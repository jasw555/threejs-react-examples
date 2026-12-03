import type { ReactNode } from "react";
import styles from "./index.module.scss";
import { formatControlValue } from "./controlMath";

export interface NumberControlProps { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void }
/** 标签同时关联滑块与数值；保留原生 range 的键盘操作、范围与步进语义。 */
export function NumberControl({ label, value, min, max, step = 0.1, unit = "", onChange }: NumberControlProps): React.JSX.Element {
  return <label className={styles.field}><span>{label}<output>{formatControlValue(value, step)}{unit}</output></span><input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(event): void => onChange(event.currentTarget.valueAsNumber)} /></label>;
}

export interface ToggleControlProps { label: string; checked: boolean; onChange: (checked: boolean) => void }
export function ToggleControl({ label, checked, onChange }: ToggleControlProps): React.JSX.Element {
  return <label className={styles.toggle}><span>{label}</span><input type="checkbox" checked={checked} onChange={(event): void => onChange(event.currentTarget.checked)} /></label>;
}

export interface SelectControlProps { label: string; value: string; options: { label: string; value: string }[]; onChange: (value: string) => void }
export function SelectControl({ label, value, options, onChange }: SelectControlProps): React.JSX.Element {
  return <label className={styles.field}><span>{label}</span><select value={value} onChange={(event): void => onChange(event.currentTarget.value)}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}

export interface ActionButtonProps { children: ReactNode; onClick: () => void }
export function ActionButton({ children, onClick }: ActionButtonProps): React.JSX.Element { return <button type="button" className={styles.action} onClick={onClick}>{children}</button>; }
