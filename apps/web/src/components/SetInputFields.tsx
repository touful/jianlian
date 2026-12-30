import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { REPS_MAX, REPS_MIN, WEIGHT_MAX, WEIGHT_MIN } from '@jiansheng/shared';
import type { WeightStep } from '../lib/weight-step';

interface SetInputFieldsProps {
  weight: string;
  reps: string;
  disabled?: boolean;
  getWeightStep: () => WeightStep;
  onWeightChange: (value: string) => void;
  onRepsChange: (value: string) => void;
  /** 输入框无障碍名前缀，如修改弹层用“修改重量”与页面录入区区分。 */
  labelPrefix?: string;
  weightLabel?: string;
  hideWeight?: boolean;
}

function adjust(value: string, delta: number, min: number, max: number, decimals = 0): string {
  const parsed = Number(value);
  const next = (Number.isFinite(parsed) ? parsed : min) + delta;
  const clamped = Math.min(max, Math.max(min, next));
  return decimals ? clamped.toFixed(decimals).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1') : String(Math.round(clamped));
}

function StepButton({
  ariaLabel,
  disabled,
  onStep,
  children,
}: {
  ariaLabel: string;
  disabled?: boolean;
  onStep: () => void;
  children: ReactNode;
}) {
  const stepRef = useRef(onStep);
  stepRef.current = onStep;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const repeatedRef = useRef(false);

  function stopRepeat() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }

  useEffect(() => stopRepeat, []);
  useEffect(() => {
    if (disabled) stopRepeat();
  }, [disabled]);

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onMouseDown={event => event.preventDefault()}
      onPointerDown={event => {
        if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
        stopRepeat();
        repeatedRef.current = false;
        timerRef.current = setTimeout(() => {
          repeatedRef.current = true;
          stepRef.current();
          intervalRef.current = setInterval(() => stepRef.current(), 110);
        }, 420);
      }}
      onPointerUp={stopRepeat}
      onPointerLeave={stopRepeat}
      onPointerCancel={stopRepeat}
      onBlur={stopRepeat}
      onClick={() => {
        if (repeatedRef.current) {
          repeatedRef.current = false;
          return;
        }
        stepRef.current();
      }}
      className="set-number-adjust"
    >
      {children}
    </button>
  );
}

function NumberField({
  id,
  label,
  value,
  disabled,
  min,
  max,
  step,
  placeholder,
  inputMode,
  onChange,
  onMinus,
  onPlus,
  ariaLabel = label, unit,
}: {
  id: string;
  label: string;
  ariaLabel?: string;
  unit?: string;
  value: string;
  disabled?: boolean;
  min: number;
  max: number;
  step: number | 'any';
  placeholder: string;
  inputMode: 'decimal' | 'numeric';
  onChange: (value: string) => void;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <div className={`set-number-field${disabled ? ' is-disabled' : ''}`}>
      <label htmlFor={id} className="set-number-label">
        {label}{unit && <span className="ml-1">（{unit}）</span>}
        <span className="sr-only">输入{label}</span>
      </label>
      {ariaLabel.startsWith('修改') && ariaLabel !== '修改重量' && label.endsWith('重量') && (
        <label htmlFor={id} className="sr-only">修改重量</label>
      )}
      <div className="set-number-controls">
        <StepButton ariaLabel={`减少${label}`} disabled={disabled} onStep={onMinus}><Minus size={16} strokeWidth={2.25} aria-hidden /></StepButton>
        <input
          id={id}
          data-long={value.length > (inputMode === 'numeric' ? 2 : 4) || undefined}
          aria-label={ariaLabel}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          inputMode={inputMode}
          type="number"
          step={step}
          min={min}
          max={max}
          placeholder={placeholder}
          className="set-number-input"
        />
        <StepButton ariaLabel={`增加${label}`} disabled={disabled} onStep={onPlus}><Plus size={16} strokeWidth={2.25} aria-hidden /></StepButton>
      </div>
    </div>
  );
}

export default function SetInputFields({
  weight,
  reps,
  disabled,
  getWeightStep,
  onWeightChange,
  onRepsChange,
  labelPrefix = '', weightLabel = '重量', hideWeight = false,
}: SetInputFieldsProps) {
  const weightId = useId();
  const repsId = useId();
  return (
    <div className="set-input-row" style={hideWeight ? { gridTemplateColumns: 'minmax(0,1fr)' } : undefined}>
      {!hideWeight && <div className="min-w-0">
        <NumberField
          id={weightId}
          label={weightLabel} unit="kg"
          ariaLabel={`${labelPrefix}${weightLabel}`}
          value={weight}
          disabled={disabled}
          min={WEIGHT_MIN}
          max={WEIGHT_MAX}
          step="any"
          placeholder="未记"
          inputMode="decimal"
          onChange={onWeightChange}
          onMinus={() => onWeightChange(adjust(weight, -getWeightStep(), WEIGHT_MIN, WEIGHT_MAX, 2))}
          onPlus={() => onWeightChange(adjust(weight, getWeightStep(), WEIGHT_MIN, WEIGHT_MAX, 2))}
        />
      </div>}
      <div className="min-w-0">
        <NumberField
          id={repsId}
          label="次数"
          ariaLabel={`${labelPrefix}次数`}
          value={reps}
          disabled={disabled}
          min={REPS_MIN}
          max={REPS_MAX}
          step={1}
          placeholder="—"
          inputMode="numeric"
          onChange={onRepsChange}
          onMinus={() => onRepsChange(adjust(reps, -1, REPS_MIN, REPS_MAX))}
          onPlus={() => onRepsChange(adjust(reps, 1, REPS_MIN, REPS_MAX))}
        />
      </div>
    </div>
  );
}
