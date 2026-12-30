import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router';
import PageHeader from '../components/PageHeader';
import StatsOverview from '../components/StatsOverview';

const ActionStatsPage = lazy(() => import('./ExerciseStats'));

export default function StatsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('view') === 'exercise' ? 'exercise' : 'overview';
  const rawExerciseId = Number(searchParams.get('exerciseId'));
  const exerciseId = Number.isInteger(rawExerciseId) && rawExerciseId > 0 ? rawExerciseId : undefined;

  function switchView(nextView: 'overview' | 'exercise', nextExerciseId?: number) {
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      if (nextView === 'exercise') {
        next.set('view', 'exercise');
        if (nextExerciseId !== undefined) next.set('exerciseId', String(nextExerciseId));
      } else {
        next.delete('view');
        next.delete('exerciseId');
      }
      return next;
    }, { replace: true });
  }

  return <div className={`stats-page${view === 'exercise' ? ' is-exercise' : ''}`}>
    <div className="stats-page-heading"><PageHeader title="统计" />
    <div className="segmented stats-view-control" aria-label="统计视图">{(['overview','exercise'] as const).map(value => <button key={value} type="button" className="segment-button" aria-pressed={view === value} onClick={() => switchView(value)}>{value === 'overview' ? '概览' : '动作趋势'}</button>)}</div></div>
    {view === 'overview' ? <StatsOverview onExercise={id => switchView('exercise', id)} /> : <Suspense fallback={<p role="status" className="py-8 text-center text-secondary">读取动作趋势…</p>}><ActionStatsPage exerciseId={exerciseId} onExerciseChange={id => switchView('exercise', id)} /></Suspense>}
  </div>;
}
