import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { Pencil } from 'lucide-react';
import type { WorkoutDTO, WorkoutSetDTO } from '@jiansheng/shared';
import { apiErrorMessage } from '../api/client';
import { apiGetWorkout, publishWorkout } from '../api';
import { isReadCanceled } from '../api/read-cache';
import { mergeWorkoutSet, removeWorkoutSet } from '../lib/workout-input';
import { useAuthStore } from '../stores/auth';
import { toLocalDateKey, toLocalTime } from '../lib/date';
import RecordSummary from '../components/RecordSummary';
import HistoryBrowser from '../components/HistoryBrowser';
import PageHeader from '../components/PageHeader';
import TrainingSetEditor, { type TrainingSetSelection } from '../components/TrainingSetEditor';
import { offlineRecoverySnapshot, resolveTrainingId, useOfflineStatus } from '../lib/offline-training';
import { pendingWorkoutIds } from '../lib/local-history';
import { cardioPace, recordTypeOf } from '@jiansheng/shared';

/** 单次训练详情：点一组即可修改或删除。 */
function WorkoutDetail({ workoutId, onBack, backLabel }: { workoutId: number; onBack: () => void; backLabel: string }) {
  const userId = useAuthStore(s => s.user?.id);
  const [remoteWorkout, setWorkout] = useState<WorkoutDTO | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<TrainingSetSelection | null>(null);
  const [confirmed, setConfirmed] = useState<Record<number, WorkoutSetDTO | null>>({});
  const revision = useOfflineStatus(s => s.revision);
  const remap = useOfflineStatus(s => s.remap);
  // 本机负ID确认后换为正式ID并保持：remap之后可被淘汰，已观察到的交接不能退回。
  // 依据上次渲染的信息调整状态（React推荐的渲染期setState形式），本轮即用新ID。
  const [knownId, setKnownId] = useState(workoutId);
  const resolvedId = userId ? resolveTrainingId(userId, knownId) : knownId;
  if (resolvedId !== knownId) setKnownId(resolvedId);
  // revision/remap是模块级离线存储的失效键：快照只在其变化时重建。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const state = useMemo(() => offlineRecoverySnapshot(userId ?? 0), [userId, revision, remap]);
  const local = state.workouts.find(w => w.id === resolvedId && (workoutId < 0 || pendingWorkoutIds(state).has(w.id)));
  // 最后pending确认可能暂时移除local；保留已展示详情直到现态读取完成，不拆掉在途编辑器。
  const [carried, setCarried] = useState<WorkoutDTO | null>(null);
  const currentSnapshot = state.workouts.find(w => w.id === resolvedId);
  const known = local ?? remoteWorkout ?? currentSnapshot ?? carried;
  // 旧详情在最后批次确认后可被磁盘剪枝；显示镜像仍须同步换号，不等待远端GET。
  const base = useMemo(() => {
    if (!known || !userId) return known;
    const id = (value: number) => resolveTrainingId(userId, value);
    if (id(known.id) === known.id && known.exercises.every(entry => id(entry.id) === entry.id && id(entry.workoutId) === entry.workoutId
      && entry.sets.every(row => id(row.id) === row.id && id(row.workoutExerciseId) === row.workoutExerciseId))) return known;
    return { ...known, id: id(known.id), exercises: known.exercises.map(entry => ({ ...entry, id: id(entry.id),
      workoutId: id(entry.workoutId), sets: entry.sets.map(row => ({ ...row, id: id(row.id), workoutExerciseId: id(row.workoutExerciseId) })) })) };
    // remap变化时resolveTrainingId结果随之变化，需重新映射。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, userId, remap]);
  // 提交后记住最后展示的详情；React在处理下一次更新前会先执行该effect，回退始终可用。
  useEffect(() => { if (base) setCarried(base); }, [base]);
  useEffect(() => {
    // 已观察到的编号交接写回详情镜像；后续批次淘汰临时remap不能让旧ID复活。
    if (!local && remoteWorkout && known === remoteWorkout && base !== remoteWorkout) setWorkout(base);
  }, [base, local, known, remoteWorkout]);
  const workout = useMemo(() => Object.entries(confirmed).reduce((current, [id, row]) => current
    ? row ? mergeWorkoutSet(current, row) : removeWorkoutSet(current, Number(id)) : current, base), [base, confirmed]);
  useEffect(() => {
    if (!base) return;
    setConfirmed(current => {
      const next = Object.fromEntries(Object.entries(current).filter(([id, row]) => {
        const saved = base.exercises.flatMap(e => e.sets).find(item => item.id === Number(id));
        return row ? !saved || JSON.stringify(saved) !== JSON.stringify(row) : !!saved;
      }));
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [base, confirmed]);
  useEffect(() => {
    if (local) { setError(''); return; }
    if (resolvedId < 0) { setError('本机训练暂时无法读取，请返回训练页恢复记录'); return; }
    let active = true; setError('');
    apiGetWorkout(resolvedId).then(value => { if (active) { setWorkout(value); setConfirmed({}); publishWorkout(value); } })
      .catch(err => { if (active && !isReadCanceled(err)) setError(apiErrorMessage(err)); });
    return () => { active = false; };
  }, [resolvedId, local]);

  const header = (title: string, eyebrow?: React.ReactNode) => <PageHeader back={{ label: backLabel, onClick: onBack }} title={title} eyebrow={eyebrow} />;
  if (error) {
    return <>{header('训练详情')}<div role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</div></>;
  }
  if (!workout) {
    return <>{header('训练详情')}<p role="status" className="py-10 text-center text-sm text-muted">加载中…</p></>;
  }

  const visibleExercises = workout.exercises.filter(e => e.sets.length > 0);
  return (
    <div>
      {header(toLocalDateKey(workout.startedAt), <>{toLocalTime(workout.startedAt)}{!workout.finishedAt && ' · 进行中'}</>)}
      {local && <p role="status" className="mb-3 text-xs text-secondary">本机已保存{pendingWorkoutIds(state).has(resolvedId) ? '，尚有待上传内容' : ''}。</p>}

      <div className="space-y-3">
        {!visibleExercises.length && <p role="status" className="py-6 text-center text-sm text-secondary">本次尚无记录</p>}
        {visibleExercises.map((e) => (
          <section key={e.id} aria-label={e.exercise.name} className="surface-card p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="min-w-0 flex-1 break-words text-lg font-bold">{e.exercise.name}</h2>
              <span className="shrink-0 text-xs text-muted">{e.sets.length} {e.sets.some(s => recordTypeOf(s) === 'cardio') ? '条记录' : '组'}</span>
            </div>
            <ul className="mt-2 divide-y divide-line-soft">
              {e.sets.map((s, i) => <li key={s.id}>
                <button type="button" onClick={() => setEditing({ row: s, exerciseId: e.exerciseId, workoutId: workout.id, name: e.exercise.name, index: i, weights: e.sets.flatMap(row => row.weight === null ? [] : [row.weight]) })} aria-label={`修改第${i + 1}组`} className="flex min-h-12 w-full items-center gap-2.5 rounded-lg py-1 text-left active:bg-sunken">
                  <span aria-hidden className="font-display flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sunken text-xs font-bold text-secondary">{i + 1}</span>
                  <span className="font-display min-w-0 flex-1 text-base font-semibold"><RecordSummary value={s} />{cardioPace(s) && <span className="block text-xs font-normal text-secondary">{cardioPace(s)}</span>}{s.notes && <span className="block whitespace-pre-wrap text-xs font-normal text-secondary">{s.notes}</span>}</span>
                  <Pencil aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted" />
                </button>
              </li>)}
            </ul>
          </section>
        ))}
      </div>

      {editing && userId != null && <TrainingSetEditor
        selection={editing} userId={userId}
        scope={{ workoutId: workout.id, startedAt: workout.startedAt, exerciseId: editing.exerciseId }}
        onSaved={saved => {
          setError('');
          if (saved.id > 0) {
            setWorkout(current => {
              const known = base ?? current;
              return known ? mergeWorkoutSet(removeWorkoutSet(known, editing.row.id), saved) : current;
            });
            if (local) setConfirmed(current => ({ ...current, [saved.id]: saved }));
          }
        }}
        onDeleted={id => {
          setError('');
          setWorkout(current => {
            const known = base ?? current;
            return known ? removeWorkoutSet(removeWorkoutSet(known, editing.row.id), id) : current;
          });
          if (local && id > 0) setConfirmed(current => ({ ...current, [id]: null }));
        }}
        onClose={() => setEditing(null)}
      />}
    </div>
  );
}

export default function HistoryPage() {
  const { workoutId } = useParams<{ workoutId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const initialDate = searchParams.get('date') ?? undefined;

  return (
    <div className="px-4 pt-4">
      {workoutId ? (
        <WorkoutDetail
          key={workoutId}
          workoutId={Number(workoutId)}
          backLabel={location.state?.fromStatistics ? '统计' : '历史'}
          onBack={() =>
            navigate(
              location.state?.fromStatistics === 'overview'
                ? '/stats'
                : location.state?.fromStatistics
                  ? location.state?.exerciseId
                    ? `/stats?view=exercise&exerciseId=${location.state.exerciseId}`
                    : '/stats?view=exercise'
                  : '/history',
            )
          }
        />
      ) : (
        <HistoryBrowser key={initialDate ?? 'history'} initialDate={initialDate} onOpen={(id) => navigate(`/history/${id}`)} />
      )}
    </div>
  );
}
