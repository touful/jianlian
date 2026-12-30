import { useEffect, useRef, useState } from 'react';
import type { WorkoutSetDTO } from '@jiansheng/shared';
import { resolveTrainingId, useOfflineStatus } from '../lib/offline-training';
import { useWorkoutStore } from '../stores/workout';
import { resolveWeightStep } from '../lib/weight-step';
import { apiErrorMessage } from '../api/client';
import SetEditSheet from './SetEditSheet';
import ConfirmDialog from './ConfirmDialog';
import type { TrainingScope } from '../api';

export interface TrainingSetSelection {
  row: WorkoutSetDTO; exerciseId: number; workoutId: number; name: string; index: number; weights: number[];
}

/** 编辑属于训练页，动作卡换编号或重新挂载不能卸载编辑表单。 */
export default function TrainingSetEditor({ selection, userId, onClose, scope, onSaved, onDeleted }: { selection: TrainingSetSelection; userId: number; onClose: () => void; scope?: TrainingScope; onSaved?: (row: WorkoutSetDTO) => void; onDeleted?: (id: number) => void }) {
  const { online, remap } = useOfflineStatus();
  const id = useRef(selection.row.id);
  id.current = remap[String(id.current)] ?? resolveTrainingId(userId, id.current);
  const workoutId = useRef(selection.workoutId);
  workoutId.current = remap[String(workoutId.current)] ?? resolveTrainingId(userId, workoutId.current);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const removing = useRef(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const row = { ...selection.row, id: id.current };
  return <>
    <SetEditSheet row={row} title={`${selection.name} · 第 ${selection.index + 1} 组`} actionError={error} actionBusy={deleting}
      notice={row.id > 0 && !online ? '这组已同步到服务器，联网后可修改或删除。' : undefined}
      getWeightStep={() => resolveWeightStep({ userId, exerciseId: selection.exerciseId, workoutId: workoutId.current, weights: selection.weights })}
      onSave={async record => {
        const saved = await useWorkoutStore.getState().updateSet(id.current, record, scope && { ...scope, workoutId: workoutId.current });
        if (active.current) onSaved?.(saved);
      }}
      onDelete={() => { if (!removing.current) setConfirmDelete(true); }} onClose={() => { if (!removing.current && active.current) onClose(); }} />
    <ConfirmDialog open={confirmDelete} title="删除这一组？" description="删除后无法恢复。" danger confirmText="删除"
      onCancel={() => setConfirmDelete(false)} onConfirm={async () => {
        if (removing.current) return;
        removing.current = true; setDeleting(true); setConfirmDelete(false); setError('');
        const target = id.current;
        try {
          const task = useWorkoutStore.getState().removeSet;
          const deleted = scope ? await task(target, { ...scope, workoutId: workoutId.current }) : await task(target);
          if (active.current) { onDeleted?.(deleted); onClose(); }
        }
        catch (err) { if (active.current) setError(apiErrorMessage(err)); }
        finally { removing.current = false; if (active.current) setDeleting(false); }
      }} />
  </>;
}
