import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { ChevronRight, TrendingUp } from 'lucide-react';
import DisclosureIcon from '../components/DisclosureIcon';
import type { ExerciseDTO, ExerciseStatDTO, StatPoint } from '@jiansheng/shared';
import { STAT_RANGES, CARDIO_META, formatDuration, formatDistance, type CardioType } from '@jiansheng/shared';
import { apiErrorMessage } from '../api/client';
import { isReadCanceled } from '../api/read-cache';
import { useReadInvalidation } from '../lib/use-read-invalidation';
import { formatVolume } from '../lib/training-display';
import { apiExerciseStats, apiListExercises } from '../api';
import { useTrainedExercises } from '../lib/use-exercise-frequency';
import { toLocalDateKey, toLocalTime, localTimeZone } from '../lib/date';
import { readPreference, writePreference } from '../lib/view-preferences';
import { useAuthStore } from '../stores/auth';
import EmptyState from '../components/EmptyState';
import ExercisePicker from '../components/ExercisePicker';
import ModalLayer from '../components/ModalLayer';
import { useTheme } from '../lib/theme';
import StatisticsInfo, { PendingStatisticsNotice } from '../components/StatisticsInfo';

echarts.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);
const METRICS = [
  { key: 'maxWeight', label: '外部/附加重量', best: '区间最高外部/附加重量', unit: 'kg' },
  { key: 'maxReps', label: '单组次数', best: '区间最多次数', unit: '次' },
  { key: 'volume', label: '每日容量', best: '单日最高容量', unit: 'kg' },
  { key: 'durationSeconds', label: '时长', best: '单日最多记录时长', unit: '秒' },
  { key: 'distanceMeters', label: '距离', best: '单日最远距离', unit: '米' },
] as const;
type MetricKey = typeof METRICS[number]['key'];

const metricValue = (metric: MetricKey, value: number, distanceType?: CardioType | null): string => metric === 'durationSeconds' ? formatDuration(value) : metric === 'distanceMeters' ? formatDistance(value, distanceType)
  : `${formatVolume(value)} ${METRICS.find(m => m.key === metric)!.unit}`;
const changeValue = (metric: MetricKey, value: number, distanceType?: CardioType | null): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${metric === 'durationSeconds' ? formatDuration(Math.abs(value)) : metric === 'distanceMeters' ? formatDistance(Math.abs(value), distanceType) : `${formatVolume(Math.abs(value))} ${METRICS.find(m => m.key === metric)!.unit}`}`;

function TrendChart({ points, unit, metric, distanceType }: { points: StatPoint[]; unit: string; metric: MetricKey; distanceType?: CardioType | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current);
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize()); observer.observe(ref.current);
    return () => { observer.disconnect(); chart.dispose(); chartRef.current = null; };
  }, []);
  const theme = useTheme(s => s.theme);
  useEffect(() => {
    // 画布不认识 CSS 变量，按当前主题读取实际色值。
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const accent = color('--accent-vivid');
    chartRef.current?.setOption({
      animation: false,
      grid: { left: 52, right: 20, top: 20, bottom: 36 },
      tooltip: { trigger: 'axis', confine: true, borderRadius: 12, padding: [8, 12], backgroundColor: color('--card'), borderColor: color('--line'), textStyle: { color: color('--ink') }, extraCssText: 'box-shadow: 0 4px 12px rgb(15 23 42 / 12%);', formatter: (params: unknown) => {
        const item = (params as Array<{ dataIndex: number }>)[0];
        const point = item ? points[item.dataIndex] : undefined;
        return point ? `${point.date}<br/>${metricValue(metric, point.value, distanceType)}` : '';
      } },
      xAxis: { type: 'time', min: points.length === 1 ? new Date(`${points[0]!.date}T00:00:00`).getTime() - 86400000 : undefined, max: points.length === 1 ? new Date(`${points[0]!.date}T00:00:00`).getTime() + 86400000 : undefined, axisLine: { lineStyle: { color: color('--line') } }, axisTick: { show: false }, axisLabel: { color: color('--secondary'), fontSize: 10, hideOverlap: true, formatter: '{MM}/{dd}' }, splitNumber: 4 },
      yAxis: { type: 'value', scale: true, minInterval: unit === '次' ? 1 : undefined, axisLabel: { color: color('--secondary'), fontSize: 10, formatter: metric === 'durationSeconds' ? (value: number) => formatDuration(value) : metric === 'distanceMeters' ? (value: number) => formatDistance(value, distanceType) : undefined }, splitLine: { lineStyle: { color: color('--line-soft'), type: 'dashed' } } },
      series: [
        { type: 'line', data: points.map(p => [new Date(`${p.date}T00:00:00`).getTime(), p.value]), smooth: false, symbolSize: points.length === 1 ? 10 : 6, showSymbol: points.length < 35, lineStyle: { width: 2.5, color: accent }, itemStyle: { color: accent }, areaStyle: { opacity: 0.16, color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: accent }, { offset: 1, color: 'rgba(0,0,0,0)' }] } } },
        // 区间数值上界描点，不代表进步或适宜时长。
        ...(points.length > 1 ? [{ type: 'line', silent: true, tooltip: { show: false }, data: [points.reduce((top, p) => p.value > top.value ? p : top)].map(p => [new Date(`${p.date}T00:00:00`).getTime(), p.value]), symbol: 'circle', symbolSize: 11, showSymbol: true, lineStyle: { width: 0 }, itemStyle: { color: color('--card'), borderColor: accent, borderWidth: 3 }, z: 3 }] : []),
      ],
    }, { notMerge: true });
  }, [points, unit, metric, theme, distanceType]);
  return <div ref={ref} role="img" aria-label="按真实日期间隔展示的训练趋势，数值见下方最近记录" className="h-60 w-full" />;
}

export default function ExerciseStats({ exerciseId, onExerciseChange }: { exerciseId?: number; onExerciseChange?: (id: number) => void }) {
  const navigate = useNavigate();
  const userId = useAuthStore(s => s.user?.id);
  const [preferences, setPreferences] = useState(() => {
    const saved = readPreference(userId, 'stats', { exerciseId: 0, range: '90d', metric: 'maxWeight' });
    return { exerciseId: exerciseId ?? (Number.isInteger(saved.exerciseId) ? saved.exerciseId : 0),
      range: STAT_RANGES.some(r => r.key === saved.range) ? saved.range : '90d',
      metric: METRICS.some(m => m.key === saved.metric) ? saved.metric as MetricKey : 'maxWeight' as MetricKey };
  });
  const [exercises, setExercises] = useState<ExerciseDTO[]>([]);
  const [data, setData] = useState<(ExerciseStatDTO & { range: string }) | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const [recentLimit, setRecentLimit] = useState(5);
  const [record, setRecord] = useState<StatPoint | null>(null);
  const [distanceType, setDistanceType] = useState<CardioType | ''>('');
  const selected = exercises.find(e => e.id === preferences.exerciseId);
  const matchingData = data?.exercise.id === selected?.id && data?.range === preferences.range ? data : null;
  const availableMetrics = METRICS.filter(m => matchingData ? matchingData.metric[m.key]?.length || m.key === 'distanceMeters' && matchingData.cardioDistances?.length
    : selected?.recordMode === 'cardio' || selected?.recordMode === 'timed' ? m.key === 'durationSeconds' : ['maxWeight', 'maxReps', 'volume'].includes(m.key));
  const metric = availableMetrics.find(m => m.key === preferences.metric) ?? availableMetrics[0] ?? METRICS[selected?.recordMode === 'timed' || selected?.recordMode === 'cardio' ? 3 : 0];
  const invalidation = useReadInvalidation(`stats:${preferences.exerciseId}:`);
  const trained = useTrainedExercises(userId, retry);
  useEffect(() => {
    if (exerciseId !== undefined) {
      setPreferences(p => p.exerciseId === exerciseId ? p : { ...p, exerciseId });
    }
  }, [exerciseId]);
  useEffect(() => { writePreference(userId, 'stats', preferences); }, [userId, preferences]);
  useEffect(() => {
    let active = true; setLoading(true); setReady(false); setError('');
    apiListExercises().then(list => {
      if (!active) return;
      setExercises(list);
      setReady(true); setLoading(false);
    }).catch(err => { if (active) { setError(apiErrorMessage(err)); setLoading(false); } });
    return () => { active = false; };
  }, [retry]);
  // 频率刷新不影响已选动作的趋势读取；无有效选择时才按最近练过的动作初始化。
  useEffect(() => {
    if (!ready || selected) return;
    const ids = new Set(exercises.map(e => e.id));
    const first = trained.find(row => ids.has(row.exerciseId));
    if (first) setPreferences(p => ids.has(p.exerciseId) ? p : { ...p, exerciseId: first.exerciseId });
  }, [ready, selected, exercises, trained]);
  useEffect(() => {
    if (!ready || !selected) return;
    let active = true; setLoading(true); setData(null); setError('');
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiExerciseStats(selected.id, preferences.range, localTimeZone(), { signal: controller.signal }).then(result => { if (active) setData({ ...result, range: preferences.range }); })
        .catch(err => { if (active && !isReadCanceled(err)) setError(apiErrorMessage(err)); }).finally(() => { if (active) setLoading(false); });
    }, 120);
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
    // selected对象随目录刷新变化身份；只按动作ID重新读取统计。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, preferences.range, ready, invalidation]);
  // 切换动作或区间的首帧也不显示旧数据或旧数据对应的自重提示。
  const currentData = selected && data?.exercise.id === selected.id && data.range === preferences.range ? data : null;
  const distanceTypes = [...new Set(currentData?.cardioDistances?.map(row => row.cardioType) ?? [])];
  const selectedDistanceType = distanceType && distanceTypes.includes(distanceType) ? distanceType : distanceTypes[0];
  const metricPoints = (key: MetricKey): StatPoint[] => key === 'distanceMeters' && currentData?.cardioDistances ? currentData.cardioDistances.filter(row => row.cardioType === selectedDistanceType).map(row => ({ date: row.date, value: row.value, workouts: (currentData.metric.durationSeconds?.find(point => point.date === row.date)?.workouts ?? []).filter(workout => row.workoutIds.includes(workout.id)) })) : currentData?.metric[key] ?? [];
  const points = metricPoints(metric.key);
  const weightPoints = currentData?.metric.maxWeight ?? [];
  const showBodyweightHint = !loading && !error && ['maxWeight', 'volume'].includes(metric.key) && weightPoints.length > 0 && weightPoints.every(point => point.value === 0);
  const latest = points.at(-1);
  const previous = points.at(-2);
  const best = points.length ? Math.max(...points.map(p => p.value)) : 0;
  const delta = latest && previous ? latest.value - previous.value : null;
  const rangeDelta = points.length > 1 ? latest!.value - points[0]!.value : null;
  const recentPoints = points.slice(-recentLimit).reverse();
  const hasEarlierRecords = recentLimit < points.length;
  // 切换动作、指标、区间或距离项目时在同一渲染内重置“显示更多”和选中记录，不先闪现旧选择。
  const viewKey = `${selected?.id}|${preferences.metric}|${preferences.range}|${selectedDistanceType}`;
  const [shownViewKey, setShownViewKey] = useState(viewKey);
  if (shownViewKey !== viewKey) {
    setShownViewKey(viewKey);
    setRecentLimit(5);
    setRecord(null);
  }
  function openRecord(point: StatPoint) {
    if (point.workouts.length === 1) navigate(`/history/${point.workouts[0]!.id}`, { state: { fromStatistics: true, exerciseId: selected?.id } });
    else setRecord(point);
  }
  const latestOf = (key: MetricKey) => metricPoints(key).at(-1);
  return <div>
    <PendingStatisticsNotice className="mb-3" />
    <button type="button" onClick={() => setPickerOpen(true)} disabled={!ready} className="surface-card mb-3 flex min-h-16 w-full items-center justify-between gap-3 p-4 text-left active:bg-subtle">
      <span className="min-w-0"><span className="block truncate text-lg font-bold">{selected?.name ?? '选择动作查看进步'}</span>{selected && <span className="mt-0.5 block text-xs text-secondary">{selected.category}</span>}</span><span className="flex shrink-0 items-center gap-0.5 text-sm font-medium text-accent-text">更换 <ChevronRight className="h-4 w-4" aria-hidden /></span>
    </button>
    <div className="stats-toolbar mb-4"><div className="segmented stats-range-control" aria-label="统计时间范围">{STAT_RANGES.slice(0, 3).map(r => <button type="button" key={r.key} aria-pressed={preferences.range === r.key} onClick={() => setPreferences(p => ({ ...p, range: r.key }))} className="segment-button">{r.label}</button>)}
      <select aria-label="更多统计时间范围" value={['180d', '365d', 'all'].includes(preferences.range) ? preferences.range : ''} onChange={e => { if (e.target.value) setPreferences(p => ({ ...p, range: e.target.value })); }} className={`segment-button min-w-0 border-0 ${['180d', '365d', 'all'].includes(preferences.range) ? 'bg-card font-semibold text-ink' : 'bg-transparent text-secondary'}`}><option value="" disabled>更多</option>{STAT_RANGES.slice(3).map(r => <option key={r.key} value={r.key}>{r.label}</option>)}</select>
    </div>
    <StatisticsInfo trend range={STAT_RANGES.find(range => range.key === preferences.range)?.label} /></div>
    {error && <div role="alert" className="mb-3 rounded-xl bg-danger-soft p-3 text-sm text-danger">{error}<button type="button" onClick={() => setRetry(n => n + 1)} className="ml-3 min-h-11 underline">重试</button></div>}
    {metric.key === 'distanceMeters' && distanceTypes.length > 0 && <label className="form-row mb-3 text-sm"><span>运动项目</span><select aria-label="距离项目" value={selectedDistanceType} onChange={e => setDistanceType(e.target.value as CardioType)} className="form-select">{distanceTypes.map(type => <option key={type} value={type}>{CARDIO_META[type].name}</option>)}</select></label>}
    <section className="surface-card overflow-hidden">
      <div role="group" aria-label="图表指标" className="grid grid-cols-3 gap-2 p-3">
        {availableMetrics.map(m => {
          const point = !loading ? latestOf(m.key) : undefined;
          const active = metric.key === m.key;
          return <button type="button" key={m.key} aria-label={m.label} aria-pressed={active} onClick={() => setPreferences(p => ({ ...p, metric: m.key }))}
            className={`min-w-0 rounded-xl border px-2.5 py-2 text-left transition-colors ${active ? 'border-accent-line bg-accent-soft' : 'border-transparent bg-subtle hover:bg-sunken'}`}>
            <span className={`block truncate text-[11px] ${active ? 'font-semibold text-accent-text' : 'text-secondary'}`}>{m.label}</span>
            <span className="font-display mt-0.5 block break-all text-lg font-bold leading-6 text-ink sm:text-xl">{point ? metricValue(m.key, point.value, selectedDistanceType) : '—'}</span>
          </button>;
        })}
      </div>
      <p className="min-h-5 px-4 text-xs text-secondary">{!loading && latest ? `最近 ${latest.date}${delta !== null ? ` · 较上次 ${changeValue(metric.key, delta, selectedDistanceType)}` : ' · 范围内仅一次记录'}` : ' '}</p>
      {showBodyweightHint && <div className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl bg-accent-soft px-3 py-2 text-sm"><p className="text-secondary">重量为0，可查看次数变化。</p><button type="button" onClick={() => setPreferences(p => ({ ...p, metric: 'maxReps' }))} className="min-h-11 shrink-0 font-medium text-accent-text underline">查看次数</button></div>}
      {loading ? <div role="status" className="flex h-60 items-center justify-center text-sm text-secondary">加载趋势…</div> : points.length ? <TrendChart points={points} unit={metric.unit} metric={metric.key} distanceType={selectedDistanceType} /> : <div className="flex h-60 items-center justify-center">{error ? <p className="text-sm text-secondary">暂时无法显示趋势</p> : <EmptyState compact icon={TrendingUp} title={selected ? '该动作在此时间段暂无记录' : '完成训练后，在这里回顾变化'} action={selected && preferences.range !== 'all' ? <button type="button" onClick={() => setPreferences(p => ({ ...p, range: 'all' }))} className="touch-button text-sm font-medium text-accent-text">查看全部时间 →</button> : undefined} />}</div>}
    </section>
    {!loading && latest && <>
      <div className="my-4 grid grid-cols-3 gap-2 text-center">
        {([[metric.best, metricValue(metric.key, best, selectedDistanceType), ''], ['较区间首次', rangeDelta !== null ? changeValue(metric.key, rangeDelta, selectedDistanceType) : '—', ''], ['训练天数', String(points.length), '天']] as const).map(([label, value, unit]) => <div key={label} className="surface-card px-2 py-3">
          <p className="truncate text-[11px] text-secondary">{label}</p>
          <p className="font-display mt-1 break-all text-lg font-bold">{value}{unit && <span className="ml-0.5 font-sans text-[11px] font-normal text-secondary">{unit}</span>}</p>
        </div>)}
      </div>
      <h2 className="section-label">最近记录</h2><div className="surface-card overflow-hidden px-4">{recentPoints.map(point => <button key={point.date} type="button" onClick={() => openRecord(point)} aria-label={`查看 ${point.date} 的训练记录`} className="flex min-h-12 w-full items-center justify-between gap-3 border-b border-line-soft py-3 text-left text-sm last:border-0 active:bg-subtle focus-visible:relative"><span className="text-secondary">{point.date}</span><span className="flex items-center gap-1 font-semibold tabular">{metricValue(metric.key, point.value, selectedDistanceType)}{point.value === best && points.length > 1 && <span className="ml-1 rounded bg-accent-soft px-1 text-[11px] font-semibold text-accent-text">区间最高值</span>}<ChevronRight className="h-3.5 w-3.5 text-muted" aria-hidden /></span></button>)}</div>
      {points.length > 5 && <div className="mt-3 flex justify-center"><button type="button" aria-expanded={recentLimit > 5} onClick={() => setRecentLimit(hasEarlierRecords ? Math.min(recentLimit + 20, points.length) : 5)} className="touch-button gap-2 text-sm font-medium text-accent-text">{hasEarlierRecords ? `查看全部记录（更早 ${Math.min(20, points.length - recentLimit)} 条）` : '收起记录'}<DisclosureIcon expanded={!hasEarlierRecords} /></button></div>}
    </>}
    <ExercisePicker open={pickerOpen} exercises={exercises} trained={trained} trainedIds={trained.map(r => r.exerciseId)} onSelect={exercise => { setPreferences(p => ({ ...p, exerciseId: exercise.id })); onExerciseChange?.(exercise.id); setPickerOpen(false); }} onClose={() => setPickerOpen(false)} />
    {record && <ModalLayer onClose={() => setRecord(null)} className="items-end lg:items-center lg:p-6">
      <section role="dialog" aria-modal="true" aria-label="选择关联训练" className="modal-sheet overflow-y-auto bg-card p-5">
        <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{record.date} 的训练记录</h2><button type="button" className="touch-button text-sm text-muted" onClick={() => setRecord(null)}>关闭</button></div>
        {<><p className="my-3 text-sm text-secondary">选择训练查看详情。</p><div className="divide-y divide-line-soft">{record.workouts.map(workout => <button key={workout.id} type="button" onClick={() => navigate(`/history/${workout.id}`, { state: { fromStatistics: true, exerciseId: selected?.id } })} className="flex min-h-14 w-full items-center justify-between gap-3 text-left text-sm"><span>{toLocalDateKey(workout.startedAt)} · {toLocalTime(workout.startedAt)} 开始</span><ChevronRight className="h-4 w-4" aria-hidden /></button>)}</div></>}
        <button type="button" className="touch-button mt-3 w-full text-sm text-accent-text" onClick={() => navigate(`/history?date=${record.date}`)}>查看该日期月历</button>
      </section>
    </ModalLayer>}
  </div>;
}
