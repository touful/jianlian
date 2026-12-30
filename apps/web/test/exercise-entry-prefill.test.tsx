// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { WorkoutExerciseDTO } from '@jiansheng/shared';
import ExerciseEntry from '../src/components/ExerciseEntry';
import { advanceSession } from '../src/lib/session-boundary';
import { loadTrainingState, persistDraft } from '../src/lib/training-persistence';
import { recordDraft } from '../src/lib/record-draft';

vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('../src/stores/auth', () => ({ useAuthStore: Object.assign((selector: (s: unknown) => unknown) => selector({ user: { id: 81 } }), { getState: () => ({ user: { id: 81 } }) }) }));

const userId = 81;
const stamp = '2026-01-01T00:00:00Z';
function entry(sets: Array<[number, number]>): WorkoutExerciseDTO {
  return {
    id: 501, workoutId: 401, exerciseId: 1, order: 1,
    exercise: { id: 1, name: '卧推', category: '胸', isSystem: true, restSeconds: null, createdAt: stamp, updatedAt: stamp },
    sets: sets.map(([weight, reps], index) => ({ id: 600 + index, workoutExerciseId: 501, weight, reps, setNumber: index + 1, completedAt: stamp })),
  } as WorkoutExerciseDTO;
}
const previous = { startedAt: '2025-12-28T10:00:00Z', sets: [{ weight: 60, reps: 8 }, { weight: 62.5, reps: 6 }] };
function renderEntry(value: WorkoutExerciseDTO, expanded = true) {
  return render(<ExerciseEntry entry={value} workoutFinished={false} expanded={expanded} onToggle={() => {}} onEditSet={() => {}} userId={userId}
    previous={previous} previousStatus="ready" onRetryPrevious={() => {}} />);
}
const field = (name: string) => screen.getByRole('spinbutton', { name: name === '重量' ? '记录重量' : name }) as HTMLInputElement;

beforeEach(async () => { advanceSession(); localStorage.clear(); await loadTrainingState(userId); });
afterEach(() => { cleanup(); advanceSession(); });

describe('动作卡输入预填与简洁折叠', () => {
  it('首组无本机输入时预填上次首组，且不再显示带入按钮', () => {
    renderEntry(entry([]));
    expect(field('重量').value).toBe('60');
    expect(field('次数').value).toBe('8');
    expect(screen.queryByRole('button', { name: '带入首组' })).toBeNull();
  });

  it('本次已有组时沿用本次最后一组，而不是上次首组', () => {
    renderEntry(entry([[70, 5], [72.5, 4]]));
    expect(field('重量').value).toBe('72.5');
    expect(field('次数').value).toBe('4');
  });

  it('参考撤回时清除自动预填，不覆盖手动输入', () => {
    const current = entry([]);
    const card = (data: typeof previous | null) => <ExerciseEntry entry={current} workoutFinished={false} expanded onToggle={vi.fn()} onEditSet={vi.fn()}
      userId={userId} previous={data} previousStatus="ready" onRetryPrevious={vi.fn()} />;
    const view = render(card(previous));
    expect(field('重量').value).toBe('60');
    view.rerender(card(null));
    expect(field('重量').value).toBe('');
    view.rerender(card(previous));
    fireEvent.change(field('重量'), { target: { value: '48' } });
    view.rerender(card(null));
    expect(field('重量').value).toBe('48');
  });

  it('下一组输入位于上次表现和已完成组之前', () => {
    renderEntry(entry([[70, 5], [72.5, 4]]));
    const input = field('重量');
    expect(input.compareDocumentPosition(screen.getByRole('button', { name: '修改第1组' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('已保存的本机草稿优先于任何参考值', () => {
    persistDraft(userId, 401, 501, { weight: '55', reps: '12', updatedAt: Date.now() });
    renderEntry(entry([]));
    expect(field('重量').value).toBe('55');
    expect(field('次数').value).toBe('12');
  });

  it('折叠时只保留名称、部位与紧凑组数，不展示最近一组或缺省标签；长按加减连续步进', () => {
    renderEntry(entry([[60, 8], [0, 12]]), false);
    const headerBtn = screen.getByRole('button', { name: '展开动作卧推' });
    expect(headerBtn.textContent).toContain('卧推胸');
    expect(headerBtn.textContent).toContain('2 组');
    expect(screen.queryByText(/最近|未标注|已结束/)).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();

    cleanup();
    vi.useFakeTimers();
    try {
      renderEntry(entry([[60, 8]]), true);
      const plusReps = screen.getByRole('button', { name: '增加次数' });
      fireEvent.pointerDown(plusReps, { button: 0, pointerType: 'mouse' });
      vi.advanceTimersByTime(650);
      fireEvent.pointerUp(plusReps);
      fireEvent.click(plusReps);
      expect(Number(field('次数').value)).toBeGreaterThanOrEqual(11);
    } finally {
      vi.useRealTimers();
    }
  });

  it('不适用的旧草稿换回目录默认后，预填按新默认负荷比较，不用上一渲染的口径', () => {
    const bodyweight = (sets: WorkoutExerciseDTO['sets']) => ({ ...entry([]), sets,
      exercise: { ...entry([]).exercise, loadType: 'bodyweight', trainingPurpose: 'resistance', weightConvention: 'unspecified' } }) as WorkoutExerciseDTO;
    persistDraft(userId, 401, 501, { weight: '20', reps: '5', updatedAt: Date.now(),
      record: { ...recordDraft(), loadType: 'external', weightConvention: 'unspecified', recordMode: 'reps', source: 'edited' } } as never);
    const view = render(<ExerciseEntry entry={bodyweight([])} workoutFinished={false} expanded onToggle={() => {}} onEditSet={() => {}} userId={userId}
      previous={null} previousStatus="ready" onRetryPrevious={() => {}} />);
    expect(field('次数').value).toBe('5');
    // 计时/心肺用完后留下的自动草稿不适用于次数型：回到目录默认（自重），并按自重参考组预填。
    persistDraft(userId, 401, 501, { weight: '', reps: '', updatedAt: Date.now(), record: { ...recordDraft(), recordMode: 'timed', source: 'auto' } } as never);
    const set = { id: 700, workoutExerciseId: 501, weight: 0, reps: 15, setNumber: 1, completedAt: stamp, recordType: 'reps', loadType: 'bodyweight', weightConvention: 'unspecified' };
    view.rerender(<ExerciseEntry entry={bodyweight([set] as never)} workoutFinished={false} expanded onToggle={() => {}} onEditSet={() => {}} userId={userId}
      previous={null} previousStatus="ready" onRetryPrevious={() => {}} />);
    expect(field('次数').value).toBe('15');
  });
});
