import { useEffect, useMemo, useState } from 'react';
import { apiTrainedExercises } from '../api';
import { pendingExerciseFrequency, useOfflineStatus } from './offline-training';
import { cachedTrained } from './training-reference';
import { useReadInvalidation } from './use-read-invalidation';

/** 频率独立于日程和训练列表加载。只接受当前读取的返回值，失败时保留同账号的离线参考。 */
export function useTrainedExercises(userId: number | undefined, refresh = 0) {
  const revision = useReadInvalidation('trained');
  const [snapshot, setSnapshot] = useState(() => ({ userId, rows: userId ? cachedTrained(userId) : [] }));
  useEffect(() => {
    if (!userId) return;
    let active = true;
    apiTrainedExercises().then(rows => { if (active) setSnapshot({ userId, rows }); }).catch(() => {});
    return () => { active = false; };
  }, [userId, revision, refresh]);
  return useMemo(() => snapshot.userId === userId ? snapshot.rows : userId ? cachedTrained(userId) : [], [userId, snapshot]);
}

export function useExerciseFrequency(userId: number | undefined, refresh = 0) {
  const reference = useTrainedExercises(userId, refresh);
  const pendingRevision = useOfflineStatus(s => s.pending ? s.revision : null);
  const ranked = useMemo(() => userId && pendingRevision != null ? pendingExerciseFrequency(userId, reference) : reference,
    [userId, reference, pendingRevision]);
  return { reference, ranked };
}
