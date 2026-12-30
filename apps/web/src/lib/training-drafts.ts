import { create } from 'zustand';
import { onSessionBoundary } from './session-boundary';
import { storedDraft, persistDraft, removeStoredDraft } from './training-persistence';

export interface TrainingDraft {
  weight: string;
  reps: string;
  updatedAt: number;
  record?: import('./record-draft').RecordDraft;
}


interface SetSubmission {
  busy: boolean;
  pending: { weight: number; reps: number } | null;
  error: string;
  saved: boolean;
}
export const EMPTY_SUBMISSION: SetSubmission = { busy: false, pending: null, error: '', saved: false };
/** 保留同会话在途状态：路由卸载不能解锁尚未确认的提交。 */
export const useSetSubmissions = create<{ entries: Record<string, SetSubmission> }>(() => ({ entries: {} }));
export const submissionKey = (userId: number | undefined, workoutId: number, entryId: number) => `${userId}:${workoutId}:${entryId}`;
export function updateSubmission(key: string, patch: Partial<SetSubmission>): void {
  useSetSubmissions.setState(state => {
    const existing = state.entries[key];
    const current = existing ?? EMPTY_SUBMISSION;
    const next: SetSubmission = { ...current, ...patch };
    if (
      current.busy === next.busy &&
      current.error === next.error &&
      current.saved === next.saved &&
      current.pending === next.pending
    ) {
      return state;
    }
    return { entries: { ...state.entries, [key]: next } };
  });
}
export function hasUnconfirmedSets(): boolean {
  return Object.values(useSetSubmissions.getState().entries).some(value => value.busy || value.pending);
}

export function readTrainingDraft(userId: number | undefined, workoutId: number, entryId: number): TrainingDraft | null {
  return userId ? storedDraft(userId, workoutId, entryId) : null;
}

export function writeTrainingDraft(
  userId: number | undefined,
  workoutId: number,
  entryId: number,
  draft: Pick<TrainingDraft, 'weight' | 'reps' | 'record'>,
): void {
  if (!userId) return;
  persistDraft(userId, workoutId, entryId, { ...draft, updatedAt: Date.now() });
}

export function clearTrainingDraft(userId: number | undefined, workoutId: number, entryId: number): void {
  if (!userId) return;
  removeStoredDraft(userId, workoutId, entryId);
}

onSessionBoundary(() => {
  useSetSubmissions.setState({ entries: {} });
});
