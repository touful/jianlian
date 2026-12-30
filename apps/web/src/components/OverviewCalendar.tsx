import { useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { TrainingOverviewDTO } from '@jiansheng/shared';
import { toLocalDateKey } from '../lib/date';

const DAY_MS = 86400000;
const PAGE_DAYS = 56;
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
const dateLabel = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;

/** 短范围直接显示日期；长期热力图在本机按八周翻页，不重新读取统计。 */
function CalendarRange({ data }: { data: TrainingOverviewDTO }) {
  const navigate = useNavigate();
  const [offset, setOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const { dates, rows, span } = useMemo(() => {
    const first = Date.parse(`${data.fromDate}T00:00:00Z`), end = Date.parse(`${data.toDate}T00:00:00Z`);
    const span = Math.round((end - first) / DAY_MS);
    // 只对日期字符串做 UTC 日历运算，不改变完成时间的归属或使用固定时区偏移。
    const start = span === 7 ? first : first - weekday(data.fromDate) * DAY_MS;
    const dates: string[] = [];
    for (let time = start; time < end; time += DAY_MS) dates.push(new Date(time).toISOString().slice(0, 10));
    if (span !== 7) while (dates.length % 7) dates.push('');
    return { dates, span, rows: new Map(data.days.map(day => [day.date, day])) };
  }, [data]);
  const heatmap = span > 30;
  const pages = heatmap ? Math.ceil(dates.length / PAGE_DAYS) : 1;
  const currentPage = Math.min(offset, Math.max(0, pages - 1));
  const right = dates.length - currentPage * PAGE_DAYS;
  const slice = heatmap ? dates.slice(Math.max(0, right - PAGE_DAYS), right) : dates;
  const visible = slice.filter(date => date >= data.fromDate && date < data.toDate);
  const max = Math.max(1, ...data.days.map(day => day.setCount));
  const today = toLocalDateKey(new Date());
  const weeks = slice.length / 7;
  function cell(date: string, index: number) {
    const valid = date >= data.fromDate && date < data.toDate;
    const count = rows.get(date)?.setCount ?? 0;
    const trained = (rows.get(date)?.workoutCount ?? 0) > 0;
    const description = `${date} · ${count} 组${trained && count === 0 ? ' · 已记录有氧' : ''}`;
    return <button type="button" key={`${date}:${index}`} disabled={!valid}
      aria-label={valid ? description : '范围外'} aria-current={date === today && valid ? 'date' : undefined}
      title={valid ? description : undefined} aria-pressed={heatmap ? selectedDate === date : undefined} onClick={() => heatmap ? setSelectedDate(date) : navigate(`/history?date=${date}`)}
      className="stats-calendar-cell" data-trained={trained || undefined} data-outside={!valid || undefined}
      style={{ '--intensity': trained ? Math.max(0.15, count / max) : 0 } as CSSProperties}>
      {!heatmap && <><span className="stats-calendar-date">{date.endsWith('-01') ? `${Number(date.slice(5, 7))}/1` : Number(date.slice(8))}</span>
        <span className="stats-calendar-mark" aria-hidden /></>}
    </button>;
  }
  return <section className={`surface-card stats-panel stats-calendar${heatmap ? ' is-heatmap' : ''}${span === 7 ? ' is-week' : ''}`} aria-label="训练日历">
    <div className="stats-panel-heading"><h2>训练日历</h2></div>
    {heatmap ? <div className="stats-heatmap-layout">
      <div className="stats-heatmap-weekdays" aria-hidden>{WEEKDAYS.map(label => <span key={label}>{label}</span>)}</div>
      <div className="stats-heatmap-main">
        <div className="stats-heatmap-months" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }} aria-hidden>
          {Array.from({ length: weeks }, (_, index) => {
            const date = slice[index * 7 + 3] || slice[index * 7];
            const previous = slice[(index - 1) * 7 + 3];
            return <span key={index}>{date && (!previous || previous.slice(0, 7) !== date.slice(0, 7)) ? `${Number(date.slice(5, 7))}月` : ''}</span>;
          })}
        </div>
        <div className="stats-calendar-grid" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}>{slice.map(cell)}</div>
      </div>
    </div> : <>
      <div className="stats-calendar-weekdays" aria-hidden>{(span === 7 ? slice.map(date => WEEKDAYS[weekday(date)]) : WEEKDAYS).map((label, index) => <span key={index}>周{label}</span>)}</div>
      <div className="stats-calendar-grid">{slice.map(cell)}</div>
    </>}
    <div className="stats-calendar-footer">
      <span className="stats-calendar-range">{visible.length ? `${dateLabel(visible[0]!)} — ${dateLabel(visible.at(-1)!)}` : '暂无日期'}
        {pages > 1 && <span className="ml-1 text-muted">{pages - currentPage}/{pages}</span>}</span>
      <div className="stats-calendar-legend" aria-label="训练组数颜色：少到多"><span>组数</span><span>少</span>{[0, 0.25, 0.6, 1].map(intensity => <i key={intensity} data-trained={intensity > 0 || undefined} style={{ '--intensity': intensity } as CSSProperties} />)}<span>多</span></div>
    </div>
    {heatmap && selectedDate && <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-2 text-sm"><span>{selectedDate} · {rows.get(selectedDate)?.setCount ?? 0} 组</span><button type="button" className="touch-button text-accent-text" onClick={() => navigate(`/history?date=${selectedDate}`)}>查看当天记录 →</button></div>}
    {pages > 1 && <div className="stats-calendar-paging">
      <button type="button" aria-label="更早的训练日历" disabled={currentPage >= pages - 1} onClick={() => setOffset(value => value + 1)} className="touch-button gap-1 text-sm text-secondary disabled:opacity-30"><ChevronLeft className="h-4 w-4" aria-hidden />更早</button>
      <button type="button" aria-label="更新的训练日历" disabled={currentPage === 0} onClick={() => setOffset(value => value - 1)} className="touch-button gap-1 text-sm text-secondary disabled:opacity-30">更新<ChevronRight className="h-4 w-4" aria-hidden /></button>
    </div>}
  </section>;
}

export default function OverviewCalendar({ data }: { data: TrainingOverviewDTO }) {
  // 换范围立即回到最新日期，普通读取更新不重置用户正在查看的历史页。
  return <CalendarRange key={`${data.fromDate}:${data.toDate}:${data.timeZone}`} data={data} />;
}
