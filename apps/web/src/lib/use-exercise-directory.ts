import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExerciseDTO } from '@jiansheng/shared';
import { cachedExercises } from './offline-training';
import { onSettingsChanged, withPendingRest } from './pending-settings';

/**
 * 叠加本机未确认休息设置的动作目录：从本机缓存起步，设置变化时就地修补。
 * applyList写入新读取的目录（同样叠加未确认设置）；onUpdated在单个动作被修补后调用。
 */
export function useExerciseDirectory(userId: number | undefined, onUpdated?: (owner: number, updated: ExerciseDTO) => void) {
  const [exercises, setExercises] = useState<ExerciseDTO[]>(() => userId ? withPendingRest(userId, cachedExercises(userId)) : []);
  const updatedCallback = useRef(onUpdated);
  useEffect(() => { updatedCallback.current = onUpdated; });
  useEffect(() => onSettingsChanged((owner, updated) => {
    if (!userId || owner !== userId) return;
    setExercises(list => withPendingRest(owner, updated ? list.map(ex => ex.id === updated.id ? updated : ex) : list));
    if (updated) updatedCallback.current?.(owner, updated);
  }), [userId]);
  const applyList = useCallback((list: ExerciseDTO[]) => {
    const shown = userId ? withPendingRest(userId, list) : list;
    setExercises(shown);
    return shown;
  }, [userId]);
  return { exercises, applyList };
}
