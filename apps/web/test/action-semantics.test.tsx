// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CARDIO_META, normalizedRecord, recordError, recordLabel, recordVolume, profileOf, isStrengthRecord, matchesProfile, type ExerciseDTO } from '@jiansheng/shared';
vi.mock('../src/lib/platform', () => ({ isNative: () => false }));
vi.mock('../src/api', () => ({ apiSyncTraining: vi.fn(), apiTrainingSyncReceipt: vi.fn(), apiGetWorkout: vi.fn(), apiResolveTrainingSync: vi.fn(), publishWorkout: vi.fn(), publishTodayWorkouts: vi.fn() }));
vi.mock('../src/api/operation', () => ({ forgetOperation: vi.fn() }));
vi.mock('../src/stores/workout', async () => { const { create } = await import('zustand'); return { useWorkoutStore: create(() => ({ removeExercise: vi.fn() })) }; });
vi.mock('../src/lib/rest-notifications', () => ({ syncRestNotification: vi.fn() }));
vi.mock('../src/lib/set-recovery', () => ({ submitPendingSet: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../src/lib/feedback', () => ({ prepareBeep: vi.fn(), playBeep: vi.fn(), haptic: vi.fn() }));
import { setDelta } from '../src/lib/training-display';
import { newRecordDraft, parseRecordDraft } from '../src/lib/record-draft';
import { formatDayTraining } from '../src/lib/history-export';
import ExercisePicker from '../src/components/ExercisePicker';
import ExerciseEntry from '../src/components/ExerciseEntry';
import SetEditSheet from '../src/components/SetEditSheet';
import TimedCardioInput from '../src/components/TimedCardioInput';
import { submitPendingSet } from '../src/lib/set-recovery';
import { writeTrainingDraft, useSetSubmissions, submissionKey } from '../src/lib/training-drafts';
import { loadTrainingState, flushTrainingState } from '../src/lib/training-persistence';
import { queueExercise, loadOfflineTraining, offlineRecoverySnapshot, queueRecord, changeTiming, editQueuedRecord, deleteQueuedSet } from '../src/lib/offline-training';
import { advanceSession } from '../src/lib/session-boundary';
const user = 88531;
const exercise = (patch: Partial<ExerciseDTO> = {}): ExerciseDTO => ({ id: 51, name: '卧推', category: '胸', equipment: '杠铃', isSystem: true, restSeconds: null, recordMode: 'reps', createdAt: '', updatedAt: '', ...profileOf({ loadType: 'external', trainingPurpose: 'resistance' }), ...patch });
const entryProps = { workoutFinished: false, expanded: true, onToggle: vi.fn(), userId: user, previous: null, previousStatus: 'ready' as const, onRetryPrevious: vi.fn(), onEditSet: vi.fn() };
beforeEach(async () => { advanceSession(); localStorage.clear(); vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); await loadTrainingState(user); await loadOfflineTraining(user); });
afterEach(() => { cleanup(); advanceSession(); vi.restoreAllMocks(); });
it('负荷未知/无附加/附加未知、助力和弹力带明确区分，不补体重、不计助力容量', () => {
  const base = { weight: 45, reps: 8, trainingPurpose: 'resistance' as const };
  expect(recordVolume({ ...base, loadType: 'external' })).toBe(360);
  for (const loadType of ['assistance','bandResistance','bodyweight','unknown'] as const) expect(recordVolume({ ...base, loadType })).toBe(0);
  expect(recordLabel({ ...base, loadType: 'assistance' })).toContain('辅助 45 kg');
  expect(recordLabel({ ...base, weight: 0, loadType: 'bodyweight' })).toContain('无附加');
  expect(recordLabel({ ...base, weight: null, loadType: 'bodyweight' })).toContain('附加未记');
  expect(recordLabel({ ...base, loadType: 'unknown' })).toContain('含义未知');
  expect(recordError({ ...base, weight: null, loadType: 'bandResistance', resistanceNote: '同一根B12' })).toBeNull();
  expect(recordError({ ...base, loadType: 'bandResistance' })).toContain('公斤');
  expect(recordError({ ...base, loadType: 'assistance', weight: -5 })).toBeTruthy();
  expect(recordError({ ...base, loadType: 'external', weight: null })).toBeNull();
  expect(recordLabel({ ...base, loadType: 'assistance', weight: null })).toContain('辅助 未记录');
  expect(recordError({ ...base, loadType: 'bodyweight', weight: 5 })).toBeTruthy();
  expect(isStrengthRecord({ ...base, trainingPurpose: 'mobility' })).toBe(false);
  const old = { ...base, trainingPurpose: null }; expect(recordVolume(old)).toBe(0);
});
it('辅助45→40/50客观显示，无绿色up；条件不同不比较，时间不通用判优劣', () => {
  const before = { weight: 45, reps: 8, loadType: 'assistance' as const, trainingPurpose: 'resistance' as const, weightConvention: 'stack' as const };
  expect(setDelta({ ...before, weight: 40 }, before)).toBe('辅助减少5kg');
  expect(setDelta({ ...before, weight: 50 }, before)).toBe('辅助增加5kg');
  expect(setDelta(before, before)).toBeNull();
  expect(setDelta({ ...before, weight: 40, reps: 6 }, before)).toBeNull();
  expect(setDelta({ ...before, loadType: 'external' }, before)).toBeNull();
  expect(setDelta({ ...before, weightConvention: 'total' }, before)).toBeNull();
  const run = { weight: null, reps: null, recordType: 'cardio' as const, cardioType: 'running' as const, durationSeconds: 4500, distanceMeters: 9500 };
  expect(setDelta({ ...run, durationSeconds: 4400 }, run)).toBe('−1分40秒');
  expect(setDelta(run, run)).toBeNull();
  expect(setDelta({ ...run, distanceMeters: 10000 }, run)).toBeNull();
});
it('搜索使用准确标签，私人同名不套系统映射；默认练过无结果可直接查看全部且不改查询', async () => {
  const glutes = exercise({ id: 52, name: '杠铃臀推', category: '腿', muscleTags: ['臀部'] });
  expect(matchesProfile(glutes,'臀部')).toBe(true); expect(matchesProfile(exercise(),'臀部')).toBe(false);
  expect(matchesProfile(exercise({ name: '杠铃臀推', muscleTags: [] }), '股四头肌')).toBe(false);
  render(<ExercisePicker open exercises={[exercise(), glutes]} trainedIds={[51]} onSelect={vi.fn()} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('搜索动作'), { target: { value: '臀部' } });
  expect(screen.getByText('已练过的动作中没有匹配项')).toBeTruthy(); expect(screen.queryByRole('button', { name: /杠铃臀推/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '查看全部动作 →' }));
  expect(screen.getByRole('button', { name: /杠铃臀推/ })).toBeTruthy(); expect((screen.getByLabelText('搜索动作') as HTMLInputElement).value).toBe('臀部');
});
it.each(['external','bodyweight','assistance','bandResistance','unknown'] as const)('%s输入、落盘、编辑、导出及离线恢复快照', async loadType => {
  const ex = exercise({ loadType, weightConvention: loadType === 'assistance' ? 'stack' : 'unspecified' });
  await queueExercise(user, ex, null); const e = offlineRecoverySnapshot(user).workouts[0].exercises[0];
  render(<ExerciseEntry entry={e} {...entryProps} />);
  fireEvent.change(screen.getByLabelText('次数'), { target: { value: '8' } });
  const label = loadType === 'assistance' ? '辅助重量' : loadType === 'unknown' ? '记录重量' : '重量';
  if (['external','assistance'].includes(loadType)) fireEvent.change(screen.getByLabelText(label), { target: { value: '45' } });
  if (loadType === 'bandResistance') { expect(screen.queryByLabelText('重量')).toBeNull(); expect(screen.queryByLabelText('阻力说明')).toBeNull(); }
  if (loadType === 'bodyweight') expect(screen.queryByLabelText('重量')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /完成本组：/ }));
  await waitFor(() => expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets).toHaveLength(1));
  const state = offlineRecoverySnapshot(user), row = state.workouts[0].exercises[0].sets[0];
  expect(row).toMatchObject({ loadType, trainingPurpose: 'resistance', reps: 8, weight: ['external','assistance'].includes(loadType) ? 45 : loadType === 'bodyweight' ? 0 : null });
  expect(state.operations.at(-1)).toMatchObject({ loadType, trainingPurpose: 'resistance' });
  const raw = localStorage.getItem(`js_training_offline_v1:${user}`); await loadOfflineTraining(user); expect(localStorage.getItem(`js_training_offline_v1:${user}`)).toBe(raw);
  cleanup(); const save = vi.fn().mockResolvedValue(undefined); render(<SetEditSheet row={row} title="修改" getWeightStep={() => 2.5} onSave={save} onClose={vi.fn()} onDelete={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('修改次数'), { target: { value: '9' } }); fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ loadType, weight: row.weight, reps: 9 })));
  await editQueuedRecord(user,row.id,{ reps: 9 }); const out = formatDayTraining(new Date().toISOString().slice(0,10),offlineRecoverySnapshot(user).workouts);
  expect(out).toContain(recordLabel({ ...row,reps:9 })); if(loadType==='assistance')expect(out).not.toContain('容量 405');
  await deleteQueuedSet(user,row.id); expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets).toHaveLength(0);
});
it('旧草稿组标记和公斤口径重挂载与编辑不丢，新界面不再要求录入口径', async () => {
  await queueExercise(user, exercise(), null);
  const entry = offlineRecoverySnapshot(user).workouts[0].exercises[0];
  writeTrainingDraft(user, entry.workoutId, entry.id, { weight: '45', reps: '8', record: { ...newRecordDraft(entry.exercise), weight: '45', reps: '8', setRole: 'work', weightConvention: 'perHand', source: 'edited', recordMode: 'reps' } });
  let view = render(<ExerciseEntry entry={entry} {...entryProps} />);
  await flushTrainingState(user);
  view.unmount();
  view = render(<ExerciseEntry entry={entry} {...entryProps} />);
  expect(screen.queryByRole('button', { name: '工作组', exact: true })).toBeNull();
  expect(screen.queryByLabelText('公斤口径')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /完成本组：/ }));
  await waitFor(() => expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets).toHaveLength(1));
  const saved = offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[0];
  expect(saved).toMatchObject({ weight: 45, reps: 8, setRole: 'work', weightConvention: 'perHand', trainingPurpose: 'resistance' });
  expect(offlineRecoverySnapshot(user).operations.at(-1)).toMatchObject({ setRole: 'work', weightConvention: 'perHand' });
  fireEvent.click(screen.getByRole('button', { name: /完成本组：/ }));
  await waitFor(() => expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[1]).toMatchObject({ setRole: null, weightConvention: 'perHand', weight: 45, reps: 8 }));
  view.unmount();
  const save = vi.fn().mockResolvedValue(undefined);
  render(<SetEditSheet row={saved} title="修改组标记" getWeightStep={() => 2.5} onSave={save} onClose={vi.fn()} onDelete={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('修改次数'), { target: { value: '9' } });
  fireEvent.click(screen.getByRole('button', { name: '保存修改', exact: true }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ weight: 45, reps: 9, setRole: 'work', weightConvention: 'perHand', trainingPurpose: 'resistance' })));
});
it('升级前自动预填的次数草稿沿用成绩和口径，去掉上一组留下的角色', async () => {
  await queueExercise(user, exercise(), null);
  const entry = offlineRecoverySnapshot(user).workouts[0].exercises[0];
  writeTrainingDraft(user, entry.workoutId, entry.id, { weight: '45', reps: '8', record: {
    ...newRecordDraft(entry.exercise), weight: '45', reps: '8', setRole: 'warmup', weightConvention: 'perHand', recordMode: 'reps' } });
  render(<ExerciseEntry entry={entry} {...entryProps} />);
  fireEvent.click(screen.getByRole('button', { name: /完成本组：/ }));
  await waitFor(() => expect(offlineRecoverySnapshot(user).operations.at(-1)).toMatchObject({ weight: 45, reps: 8, setRole: null, weightConvention: 'perHand' }));
});
it.each([true, false])('旧计时草稿保留明确编辑的首组标记，自动预填和后续组不继承（编辑：%s）', async edited => {
  const ex = exercise({ recordMode: 'timed', loadType: 'added', weightConvention: 'total' });
  await queueExercise(user, ex, null);
  const entry = offlineRecoverySnapshot(user).workouts[0].exercises[0];
  writeTrainingDraft(user, entry.workoutId, entry.id, { weight: '5', reps: '', record: {
    ...newRecordDraft(ex), weight: '5', setRole: 'work', targetSeconds: '50', recordMode: 'timed', manualIntent: crypto.randomUUID(),
    catalogSignature: JSON.stringify([ex.recordMode, null, ex.loadType, ex.trainingPurpose, ex.weightConvention]),
    carrySettings: !edited, source: edited ? 'edited' : undefined } });
  const at = Date.now(), clock = vi.spyOn(Date, 'now').mockReturnValue(at);
  render(<TimedCardioInput entry={entry} userId={user} supplement={false} />);
  for (const i of [0, 1]) {
    fireEvent.click(await screen.findByRole('button', { name: '开始计时' }));
    const finish = await screen.findByRole('button', { name: '完成本组' });
    expect(offlineRecoverySnapshot(user).timings![String(entry.id)]).toMatchObject({ weight: 5, targetSeconds: 50, setRole: edited && !i ? 'work' : null });
    clock.mockReturnValue(at + (i + 1) * 30000);
    fireEvent.click(finish);
    await waitFor(() => expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[i]).toMatchObject({ durationSeconds: 30, weight: 5, setRole: edited && !i ? 'work' : null }));
  }
});
it('自重附加5kg、计时40秒快照，拉伸和平衡不混力量工作组；目录改后不改旧数据', async () => {
  const ex = exercise({ recordMode:'timed', name:'平板支撑', loadType:'bodyweight' });
  await queueExercise(user,ex,null); const e = offlineRecoverySnapshot(user).workouts[0].exercises[0];
  const d = newRecordDraft(ex); expect(d.weight).toBe('0');
  const fields = parseRecordDraft({ ...d, loadType:'added',weight:'5',seconds:'40',trainingPurpose:'resistance',weightConvention:'total' },'timed');
  await queueRecord(user,e.id,fields); expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[0]).toMatchObject({ durationSeconds:40,weight:5,loadType:'added' });
  expect(recordVolume(fields)).toBe(0);
  const at=Date.now(); const clock=vi.spyOn(Date,'now').mockReturnValue(at);
  await changeTiming(user,e.id,'start',{ weight:null,setRole:'work',targetSeconds:null,loadType:'none',trainingPurpose:'mobility' }); clock.mockReturnValue(at+30000);
  await queueRecord(user,e.id,{ ...fields },false,offlineRecoverySnapshot(user).timings![String(e.id)].token);
  expect(isStrengthRecord(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[1])).toBe(false);
});
it('旧未知批次原文、指纹输入和时间不因升级/新记录而改变；旧草稿字段保留', async () => {
  await queueExercise(user,exercise(),null);const e=offlineRecoverySnapshot(user).workouts[0].exercises[0];
  await queueRecord(user,e.id,{weight:45,reps:8}); const s=offlineRecoverySnapshot(user);
  const operations=s.operations; const batch={key:crypto.randomUUID(),createdAt:Date.now(),count:operations.length,operations,attempted:true};
  localStorage.setItem(`js_training_offline_v1:${user}`,JSON.stringify({...s,batch}));
  const expected=JSON.stringify(batch);await loadOfflineTraining(user);expect(JSON.stringify(offlineRecoverySnapshot(user).batch)).toBe(expected);
  await queueRecord(user,e.id,{weight:null,reps:9,loadType:'bandResistance',trainingPurpose:'resistance',resistanceNote:'T2'});
  expect(JSON.stringify(offlineRecoverySnapshot(user).batch)).toBe(expected);expect(offlineRecoverySnapshot(user).operations.slice(0,batch.count)).toEqual(operations);
  await expect(editQueuedRecord(user,operations.at(-1)!.localId,{weight:40})).rejects.toThrow('正在同步');
  await flushTrainingState(user);
});
it.each([{loadType:'added' as const,weight:'5',purpose:'resistance' as const},{loadType:'none' as const,weight:'',purpose:'mobility' as const}])('连续计时保留$loadType/$purpose及重挂载，不恢复已消费时长', async scenario => {
  const ex=exercise({recordMode:'timed',loadType:scenario.loadType,trainingPurpose:scenario.purpose});await queueExercise(user,ex,null);const e=offlineRecoverySnapshot(user).workouts[0].exercises[0];
  let view=render(<TimedCardioInput entry={e} userId={user} supplement={false}/>);
  expect(screen.queryByLabelText('本次负荷')).toBeNull();
  if(scenario.weight)fireEvent.change(screen.getByLabelText('附加重量kg'),{target:{value:scenario.weight}});
  expect(screen.queryByLabelText('本次用途')).toBeNull();
  const at=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(at);
  fireEvent.click(screen.getByRole('button',{name:'开始计时'}));await screen.findByRole('button',{name:'完成本组'});
  clock.mockReturnValue(at+30000);fireEvent.click(screen.getByRole('button',{name:'完成本组'}));await waitFor(()=>expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets).toHaveLength(1));
  await screen.findByRole('button',{name:'开始计时'});view.unmount();
  view=render(<TimedCardioInput entry={e} userId={user} supplement={false}/>);expect(screen.queryByRole('timer')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'开始计时'}));await screen.findByRole('button',{name:'完成本组'});
  clock.mockReturnValue(at+60000);fireEvent.click(screen.getByRole('button',{name:'完成本组'}));await waitFor(()=>expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets).toHaveLength(2));
  for(const row of offlineRecoverySnapshot(user).workouts[0].exercises[0].sets)expect(row).toMatchObject({loadType:scenario.loadType,weight:scenario.weight?5:null,trainingPurpose:scenario.purpose,durationSeconds:30});
  view.unmount();
});
it('旧待确认组优先原请求恢复，不被当前带阻力/缺草稿校验挡住或改写',async()=>{
  const pendingUser=user+30,ex=exercise({loadType:'bandResistance'}),e={id:91,workoutId:81,exerciseId:ex.id,order:1,exercise:ex,sets:[]};
  const pending={id:crypto.randomUUID(),workoutId:81,entryId:91,exerciseName:ex.name,weight:45,reps:8,createdAt:Date.now(),attempted:true,restSeconds:90,supplement:false};
  const raw=JSON.stringify({drafts:{},pending:{[pending.id]:pending},timer:null});localStorage.setItem(`js_training_state_v2:${pendingUser}`,raw);await loadTrainingState(pendingUser);await loadOfflineTraining(pendingUser);
  useSetSubmissions.setState({entries:{[submissionKey(pendingUser,81,91)]:{busy:false,pending:{weight:45,reps:8},error:'',saved:false}}});
  render(<ExerciseEntry entry={e} {...entryProps} userId={pendingUser}/>);fireEvent.click(screen.getByRole('button',{name:`重试同一组：${ex.name}`}));
  await waitFor(()=>expect(submitPendingSet).toHaveBeenCalledWith(pendingUser,pending));
  expect(screen.queryByRole('alert')).toBeNull();expect(localStorage.getItem(`js_training_state_v2:${pendingUser}`)).toBe(raw);expect(offlineRecoverySnapshot(pendingUser).operations).toEqual([]);
});
it('心肺9.5km75分钟及无距离、间歇复用实际字段', async () => {
  const ex=exercise({name:'跑步',recordMode:'cardio',cardioType:'running',loadType:'none',trainingPurpose:'cardio'});await queueExercise(user,ex,null);const e=offlineRecoverySnapshot(user).workouts[0].exercises[0];
  render(<TimedCardioInput entry={e} userId={user} supplement={false}/>);
  fireEvent.change(screen.getByLabelText('时'),{target:{value:'1'}});fireEvent.change(screen.getByLabelText('分'),{target:{value:'15'}});fireEvent.change(screen.getByLabelText('距离（公里）'),{target:{value:'9.5'}});
  expect(screen.getByText('7分54秒/公里')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'保存有氧'}));await waitFor(()=>expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets).toHaveLength(1));
  expect(offlineRecoverySnapshot(user).workouts[0].exercises[0].sets[0]).toMatchObject({loadType:'none',trainingPurpose:'cardio',durationSeconds:4500,distanceMeters:9500});
  expect(CARDIO_META.elliptical.distance).toBe(false); expect(recordError(normalizedRecord({recordType:'cardio',cardioType:'elliptical',weight:null,reps:null,durationSeconds:1800}))).toBeNull();
});
