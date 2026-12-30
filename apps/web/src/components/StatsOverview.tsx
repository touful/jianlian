import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { CalendarDays, ChevronRight, Dumbbell, Layers, TrendingUp } from 'lucide-react';
import type { ExerciseRecordsDTO } from '@jiansheng/shared';
import { CATEGORY_META, STAT_RANGES, formatDuration, formatDistance, CARDIO_META } from '@jiansheng/shared';
import { apiTrainingOverview, apiExerciseRecords } from '../api';
import { apiErrorMessage } from '../api/client';
import { isReadCanceled } from '../api/read-cache';
import { cachedOverview, type OverviewSnapshot } from '../lib/statistics-cache';
import { useReadInvalidation } from '../lib/use-read-invalidation';
import { useAuthStore } from '../stores/auth';
import { readPreference, writePreference } from '../lib/view-preferences';
import { formatVolume } from '../lib/training-display';
import { loadLabel } from '@jiansheng/shared';
import { localTimeZone, toLocalDateKey } from '../lib/date';
import DisclosureIcon from './DisclosureIcon';
import EmptyState from './EmptyState';
import StatisticsInfo, { PendingStatisticsNotice } from './StatisticsInfo';
import OverviewCalendar from './OverviewCalendar';

function RecordList({ onExercise }: { onExercise: (id: number) => void }) {
  const navigate = useNavigate();
  const [data, setData] = useState<ExerciseRecordsDTO | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const invalidation = useReadInvalidation('stats:records:');
  useEffect(() => {
    const controller = new AbortController(); controllerRef.current = controller; setBusy(true); setError(''); setData(null);
    apiExerciseRecords(0, { signal: controller.signal }).then(value => { if (!controller.signal.aborted) setData(value); }).catch(err => { if (!controller.signal.aborted && !isReadCanceled(err)) setError(apiErrorMessage(err)); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [retry, invalidation]);
  async function more() {
    if (!data?.nextCursor || busy) return;
    const controller = controllerRef.current;
    if (!controller || controller.signal.aborted) return;
    setBusy(true); setError('');
    try { const next = await apiExerciseRecords(data.nextCursor, { signal: controller.signal }); if (!controller.signal.aborted) setData(value => value ? { records: [...value.records, ...next.records], nextCursor: next.nextCursor } : next); }
    catch (err) { if (!controller.signal.aborted && !isReadCanceled(err)) setError(apiErrorMessage(err)); } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <>
    <div className="stats-record-grid">{data?.records.map(({ exercise, maxRecordedWeight: record }) => <div key={exercise.id} className="flex min-w-0 items-center gap-2 border-t border-line-soft py-3">
      <button type="button" aria-label={`查看${exercise.name}动作趋势`} className="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left text-sm font-semibold" onClick={() => onExercise(exercise.id)}><span className="min-w-0 break-words">{exercise.name}</span><ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden /></button>
      <button type="button" className="min-h-11 shrink-0 text-right text-sm tabular" aria-label={`查看${exercise.name}纪录来源`} onClick={() => navigate(`/history/${record.workoutId}`, { state: { fromStatistics: 'overview' } })}>
        <span className="font-semibold">{loadLabel(record)} × {record.reps} 次</span><span className="mt-0.5 block text-[11px] text-muted">{toLocalDateKey(record.startedAt)} →</span>
      </button>
    </div>)}</div>
    {busy && <p role="status" className="py-3 text-sm text-secondary">读取纪录…</p>}
    {error && <div role="alert" className="text-sm text-danger">{error}<button type="button" className="touch-button ml-2 text-accent-text" onClick={() => data ? void more() : setRetry(value => value + 1)}>重试</button></div>}
    {data && !data.records.length && <p className="py-3 text-sm text-muted">还没有动作纪录</p>}
    {data?.nextCursor && <button type="button" disabled={busy} className="touch-button mt-2 w-full text-sm text-accent-text" onClick={() => void more()}>查看更多动作</button>}
  </>;
}

export default function StatsOverview({ onExercise }: { onExercise: (id: number) => void }) {
  const userId = useAuthStore(state => state.user?.id);
  const zone = localTimeZone();
  const [days, setDays] = useState(() => { const saved = readPreference(userId, 'overview', { days: 30 }).days; return [7,30,90,180,365].includes(saved) ? saved : 30; });
  const [snapshot, setSnapshot] = useState<OverviewSnapshot | null>(() => userId ? cachedOverview(userId, days, zone) : null);
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [retry, setRetry] = useState(0), [volume, setVolume] = useState(false), [recordsOpen, setRecordsOpen] = useState(false), [recordsMounted, setRecordsMounted] = useState(false);
  const invalidation = useReadInvalidation('stats:overview:');
  useEffect(() => { writePreference(userId, 'overview', { days }); }, [userId, days]);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setSnapshot(cachedOverview(userId, days, zone)); setLoading(true); setError('');
    apiTrainingOverview(userId, days, zone, { signal: controller.signal, force: retry > 0 })
      .then(value => { if (!controller.signal.aborted) setSnapshot(value); })
      .catch(err => { if (!isReadCanceled(err)) setError(apiErrorMessage(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [userId, days, zone, retry, invalidation]);
  const snapshotMatches = snapshot?.data.timeZone === zone && Math.round((Date.parse(`${snapshot.data.toDate}T00:00:00Z`) - Date.parse(`${snapshot.data.fromDate}T00:00:00Z`)) / 86400000) === days;
  const data = snapshotMatches ? snapshot!.data : undefined;
  const categories = [...(data?.categories ?? [])].sort((a, b) => (volume ? b.volume - a.volume : b.setCount - a.setCount) || a.category.localeCompare(b.category));
  const total = categories.reduce((sum, row) => sum + (volume ? row.volume : row.setCount), 0);
  return <div className="stats-overview space-y-4 pb-5">
    <div className="stats-toolbar"><div className="segmented stats-range-control" aria-label="概览时间范围">{STAT_RANGES.slice(0, 3).map(range => <button type="button" key={range.days} className="segment-button" aria-pressed={days === range.days} onClick={() => setDays(range.days!)}>{range.label}</button>)}
      <select aria-label="更多概览时间范围" className="segment-button min-w-0 border-0" value={days > 90 ? days : ''} onChange={event => setDays(Number(event.target.value))}><option value="" disabled>更多</option><option value="180">半年</option><option value="365">1年</option></select>
    </div>
    <StatisticsInfo range={data ? `${data.fromDate} — ${new Date(Date.parse(`${data.toDate}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)}` : undefined} updatedAt={data ? snapshot?.updatedAt : undefined} /></div>
    <PendingStatisticsNotice />
    {error && <div role="alert" className="rounded-xl bg-accent-soft px-3 py-2 text-sm text-secondary">{snapshot ? '网络不可用，暂显示上次读取结果。' : `暂时无法读取统计：${error}`}<button type="button" className="touch-button ml-1 text-accent-text" onClick={() => setRetry(value => value + 1)}>重试</button></div>}
    {!data && loading && <p role="status" className="py-8 text-center text-secondary">读取训练概览…</p>}
    {data && <>
      <div className="stats-metrics" aria-label="训练概览数字">
        {([['训练天数', data.totals.trainingDays, '天', CalendarDays], ['训练次数', data.totals.workoutCount, '次', Dumbbell], ['抗阻组数', data.totals.setCount, '组', Layers], ['总容量', data.totals.volume, 'kg', TrendingUp]] as const).map(([label, value, unit, Icon], index) =>
          <div key={label} className={`surface-card stats-metric${index === 0 ? ' is-featured' : ''}`}><p className="flex items-center gap-1.5 text-xs text-secondary"><Icon className="h-4 w-4" aria-hidden />{label}</p><p className="font-display stats-metric-value" data-long={formatVolume(value).length > 5 || undefined}><span>{formatVolume(value)}</span><span className="stats-metric-unit font-sans">{unit}</span></p></div>)}
      </div>
      <div className="stats-detail-grid">
      <OverviewCalendar data={data} />
      {(data.totals.setCount > 0 || data.totals.workoutCount === 0) && <section className="surface-card stats-panel stats-distribution" aria-label="部位分布">
        <div className="stats-panel-heading"><h2>部位分布</h2><div className="segmented stats-metric-control">{[false,true].map(value => <button key={String(value)} type="button" aria-pressed={volume === value} className="segment-button" onClick={() => setVolume(value)}>{value ? '容量' : '组数'}</button>)}</div></div>
        <div className="stats-distribution-rows">{categories.filter(row => (volume ? row.volume : row.setCount) > 0).map(row => {
          const value = volume ? row.volume : row.setCount;
          const share = total > 0 ? 100 * value / total : 0;
          const percent = value > 0 && share < 1 ? '<1%' : `${Math.round(share)}%`;
          return <div key={row.category} className="stats-distribution-row"><div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm"><span className="font-medium text-body">{row.category}</span><span className="stats-distribution-value tabular text-secondary">{formatVolume(value)} {volume ? 'kg' : '组'}<span className="stats-distribution-percent">{percent}</span></span></div><div className="stats-distribution-track"><div role="img" aria-label={`${row.category}占比 ${percent}`} className="stats-distribution-bar" style={{ width: `${share}%`, backgroundColor: CATEGORY_META[row.category as keyof typeof CATEGORY_META]?.color ?? 'var(--accent)' }} /></div></div>;
        })}</div>
        {!categories.length && <EmptyState compact icon={Dumbbell} title="这个范围还没有训练记录" />}
        {volume && categories.length > 0 && total === 0 && <p className="mt-4 text-xs leading-5 text-secondary">本区间没有重量容量。</p>}
      </section>}
      </div>
      {data.activity && (data.activity.timedSets > 0 || data.activity.cardioCount > 0 || !!data.activity.mobilitySeconds || !!data.activity.balanceSeconds || !!data.activity.unknownPurposeCount) && <section className="surface-card space-y-2 p-4 text-sm" aria-label="计时与有氧">
        {data.activity.timedSets > 0 && <p>计时 {data.activity.timedSets}组 · {formatDuration(data.activity.staticSeconds)}</p>}
        {!!data.activity.mobilitySeconds && <p>柔韧/活动度 · {formatDuration(data.activity.mobilitySeconds)}</p>}
        {!!data.activity.balanceSeconds && <p>平衡/身体控制 · {formatDuration(data.activity.balanceSeconds)}</p>}
        {!!data.activity.unknownPurposeCount && <p>用途未明确 {data.activity.unknownPurposeCount}条 · 不计抗阻组数</p>}
        {data.activity.cardio.map(row => <p key={row.type}>{CARDIO_META[row.type].name} · {row.count}次 · {formatDuration(row.durationSeconds)}{row.distanceMeters != null ? ` · ${formatDistance(row.distanceMeters, row.type)}` : ''}</p>)}
      </section>}
    </>}
    <section className="surface-card overflow-hidden"><button type="button" aria-label="动作纪录" aria-expanded={recordsOpen} className="stats-record-toggle" onClick={() => { setRecordsMounted(true); setRecordsOpen(value => !value); }}><span className="flex items-center gap-2"><TrendingUp className="h-4 w-4 text-accent-text" aria-hidden />动作纪录</span><span className="flex items-center gap-2"><span className="text-xs font-normal text-secondary">外部/附加重量</span><DisclosureIcon expanded={recordsOpen} /></span></button>{(recordsOpen || recordsMounted) && <div hidden={!recordsOpen} className="px-4 pb-4"><RecordList onExercise={onExercise} /></div>}</section>
  </div>;
}
