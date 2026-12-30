import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { ExerciseDTO } from '@jiansheng/shared';
import { DEFAULT_REST_SECONDS, REST_PRESETS, REST_SECONDS_MAX, REST_SECONDS_MIN, isRestSeconds } from '@jiansheng/shared';
import { apiErrorMessage, isNetworkFailure } from '../api/client';
import { apiListExercises } from '../api';
import { useAuthStore } from '../stores/auth';
import { useTimerStore } from '../stores/timer';
import { cachedExercises } from '../lib/offline-training';
import { useExerciseDirectory } from '../lib/use-exercise-directory';
import { useExerciseFrequency } from '../lib/use-exercise-frequency';
import { flushPendingSettings, queueDefaultRest, queueExerciseRest, useSettingsSyncStatus, withPendingRest } from '../lib/pending-settings';
import ExercisePicker from '../components/ExercisePicker';
import ProfileSettingsLayout from '../components/ProfileSettingsLayout';

export default function RestSettingsPage() {
  const user = useAuthStore(state => state.user);
  const userId = user?.id;
  const { ranked } = useExerciseFrequency(userId);
  const [okMsg, setOkMsg] = useState('');
  // ---------- 组间休息配置 ----------
  const { exercises, applyList } = useExerciseDirectory(userId, (owner, updated) => {
    if (dirtyExercises.current.has(updated.id)) return;
    const effective = withPendingRest(owner, [updated])[0]!;
    setRestDrafts(current => ({ ...current, [updated.id]: effective.restSeconds == null ? '' : String(effective.restSeconds) }));
  });
  const [defaultRest, setDefaultRest] = useState(() => String(user?.defaultRestSeconds ?? DEFAULT_REST_SECONDS));
  const [restDrafts, setRestDrafts] = useState<Record<number, string>>({});
  const dirtyDefault = useRef(false);
  const dirtyExercises = useRef(new Set<number>());
  const applyDrafts = (list: ExerciseDTO[]) => setRestDrafts(current => Object.fromEntries(list.map(ex =>
    [ex.id, dirtyExercises.current.has(ex.id) ? current[ex.id] ?? '' : ex.restSeconds == null ? '' : String(ex.restSeconds)])));
  useEffect(() => {
    if (!dirtyDefault.current) setDefaultRest(String(user?.defaultRestSeconds ?? DEFAULT_REST_SECONDS));
  }, [user?.defaultRestSeconds]);
  const syncError = useSettingsSyncStatus(state => state.error);
  const [restError, setRestError] = useState('');
  const [restPickerOpen, setRestPickerOpen] = useState(false);
  const [restExerciseId, setRestExerciseId] = useState<number | null>(null);
  const selectedRestExercise = exercises.find(ex => ex.id === restExerciseId);
  const [exercisesLoaded, setExercisesLoaded] = useState(false);
  const [exercisesError, setExercisesError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);

  // 进入休息子页后才读取动作库，沿用共享 API 的缓存与账号边界。
  useEffect(() => {
    setExercisesError('');
    let active = true;
    const apply = (list: ExerciseDTO[]) => {
      applyDrafts(applyList(list)); setExercisesLoaded(true);
    };
    if (userId && cachedExercises(userId).length) apply(cachedExercises(userId));
    apiListExercises()
      .then((list) => {
        if (!active) return;
        apply(list);
      })
      .catch((err) => { if (active && !(isNetworkFailure(err) && userId && cachedExercises(userId).length)) setExercisesError(apiErrorMessage(err)); });
    return () => { active = false; };
    // 仅重试或换账号时重新读取；applyDrafts按当时的脏标记合并。
  }, [loadAttempt, userId, applyList]);

  async function saveDefaultRest(raw = defaultRest) {
    setOkMsg('');
    const n = Number(raw);
    if (!isRestSeconds(n)) {
      setRestError(`默认时长需为 ${REST_SECONDS_MIN}-${REST_SECONDS_MAX} 的整数秒`);
      return;
    }
    if (!user) return;
    if (n === user.defaultRestSeconds) { dirtyDefault.current = false; setRestError(''); setOkMsg('已生效'); return; }
    setRestError('');
    try {
      queueDefaultRest(user.id, n); dirtyDefault.current = false;
      useAuthStore.setState({ user: { ...user, defaultRestSeconds: n } });
      useTimerStore.getState().setDefault(n);
      setOkMsg('已生效');
      void flushPendingSettings(user.id);
    } catch (err) { setRestError(apiErrorMessage(err)); }
  }

  /** 单个动作失焦即写入本机最新值；留空跟随默认，补发共用持久队列。 */
  function commitExerciseRest(ex: ExerciseDTO) {
    setOkMsg('');
    const raw = (restDrafts[ex.id] ?? '').trim();
    let value: number | null = null;
    if (raw !== '') {
      const n = Number(raw);
      if (!isRestSeconds(n)) {
        setRestError(`动作时长需为 ${REST_SECONDS_MIN}-${REST_SECONDS_MAX} 的整数秒，或留空跟随默认`);
        return;
      }
      value = n;
    }
    if (!user) return;
    if (value === ex.restSeconds) { dirtyExercises.current.delete(ex.id); return; }
    setRestError('');
    try {
      queueExerciseRest(user.id, ex.id, value); dirtyExercises.current.delete(ex.id);
      setOkMsg('已生效');
      void flushPendingSettings(user.id);
    } catch (err) { setRestError(apiErrorMessage(err)); }
  }

  const savedDefault = user?.defaultRestSeconds ?? DEFAULT_REST_SECONDS;
  const restRows = [
    ...(selectedRestExercise ? [selectedRestExercise] : []),
    ...exercises.filter(ex => ex.restSeconds != null && ex.id !== restExerciseId),
  ];

  return <ProfileSettingsLayout title="组间休息">
    {okMsg && <p role="status" className="mb-4 rounded-xl bg-success-soft px-3 py-2 text-sm text-success">{okMsg}</p>}
    <section aria-label="默认休息时长" className="surface-card mb-6 p-4">
      <h2 className="mb-3 text-sm font-semibold">默认时长</h2>
      <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="常用默认时长">
        {REST_PRESETS.map(seconds => <button key={seconds} type="button" aria-label={`${seconds} 秒`} aria-pressed={savedDefault === seconds} onClick={() => { setDefaultRest(String(seconds)); void saveDefaultRest(String(seconds)); }} className="touch-button min-w-0 rounded-xl border border-line px-0 text-sm tabular aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-accent-text">{seconds}</button>)}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <input
          value={defaultRest}
          onChange={(e) => { dirtyDefault.current = true; setDefaultRest(e.target.value); setOkMsg(''); setRestError(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter') void saveDefaultRest(); }}
          aria-label="默认休息秒数"
          inputMode="numeric"
          type="number"
          min={REST_SECONDS_MIN}
          max={REST_SECONDS_MAX}
          className="tabular min-h-11 w-20 rounded-xl border border-line bg-card px-3 text-center font-semibold outline-none focus:border-accent"
        />
        <span className="text-sm text-muted">秒</span>
        <button
          type="button"
          onClick={() => void saveDefaultRest()}
          className="touch-button ml-auto rounded-xl bg-accent px-4 text-sm font-bold text-on-accent active:scale-95 disabled:opacity-50"
        >
          保存默认
        </button>
      </div>
    </section>
    <section aria-label="动作休息设置" className="surface-card p-4">
      <h2 className="text-sm font-semibold">按动作单独设置</h2>
      <p className="mb-3 mt-1 text-xs text-secondary">自动保存，留空用默认</p>
      {restRows.length > 0 && <ul className="mb-3 divide-y divide-line-soft rounded-xl border border-line-soft">
        {restRows.map((ex) => (
          <li key={ex.id} className="flex min-h-14 items-center gap-2 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-medium">{ex.name}</span>
              <span className="block text-xs text-muted">{ex.category}</span>
            </span>
            <input
              value={restDrafts[ex.id] ?? ''}
              onChange={(e) => { dirtyExercises.current.add(ex.id); setRestDrafts(current => ({ ...current, [ex.id]: e.target.value })); setOkMsg(''); setRestError(''); }}
              onBlur={() => void commitExerciseRest(ex)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              aria-label={`${ex.name} 休息秒数`}
              inputMode="numeric"
              type="number"
              min={REST_SECONDS_MIN}
              max={REST_SECONDS_MAX}
              placeholder={String(savedDefault)}
              className="tabular min-h-11 w-20 shrink-0 rounded-xl border border-line bg-card px-2 text-center text-sm font-semibold outline-none focus:border-accent"
            />
            <span className="shrink-0 text-xs text-muted">秒</span>
          </li>
        ))}
      </ul>}
      <button type="button" disabled={!exercisesLoaded && !exercisesError} onClick={() => exercisesError ? setLoadAttempt(value => value + 1) : setRestPickerOpen(true)} className="touch-button w-full gap-1.5 rounded-xl border border-dashed border-line-strong text-sm font-medium text-accent-text disabled:opacity-50">
        <Plus className="h-4 w-4" aria-hidden />{exercisesLoaded ? '选择动作设置休息' : exercisesError ? '重试加载动作' : '加载动作库…'}
      </button>
      {exercisesError && <p role="alert" className="mt-3 text-xs text-danger">{exercisesError}</p>}
    </section>
    {restError && <p role="alert" className="mt-3 text-sm text-danger">{restError}</p>}
    {syncError && <p role="alert" className="mt-3 text-sm text-danger">{syncError}</p>}
    <ExercisePicker open={restPickerOpen} purpose="rest" exercises={exercises} trained={ranked} onSelect={ex => { setRestExerciseId(ex.id); setRestPickerOpen(false); }} onClose={() => setRestPickerOpen(false)} />
  </ProfileSettingsLayout>;
}
