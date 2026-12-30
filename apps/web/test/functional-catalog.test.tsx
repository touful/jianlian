// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FUNCTIONAL_CATALOG, recordLabel, recordVolume, isStrengthRecord, type ExerciseDTO } from '@jiansheng/shared';
import { newRecordDraft, parseRecordDraft } from '../src/lib/record-draft';
import { formatDayTraining } from '../src/lib/history-export';
import ExercisePicker from '../src/components/ExercisePicker';
import RecordFields from '../src/components/RecordFields';
import ExerciseFormSheet, { exerciseDraft } from '../src/components/ExerciseFormSheet';

const exercises=FUNCTIONAL_CATALOG.map((e,i)=>({...e,id:900+i,isSystem:true,restSeconds:null,createdAt:'',updatedAt:''})) as ExerciseDTO[];
afterEach(cleanup);
it('新条目在全部动作中按别名/肌肉组合精确查找，不把旧同名个人动作删掉', () => {
  const onSelect=vi.fn();
  render(<ExercisePicker open exercises={[...exercises,{...exercises[0]!,id:123,name:'大腿伸展训练器',isSystem:false}]} onSelect={onSelect} onClose={vi.fn()} />);
  const search=screen.getByLabelText('搜索动作');
  for(const [q,name] of [['髂腰肌','半跪姿髋屈肌拉伸'],['哑铃 胸托','上斜凳胸托哑铃划船'],['哈克 提踵','哈克提踵'],['单腿蹬伸','大腿单腿蹬伸训练器']]) {
    fireEvent.change(search,{target:{value:q}});expect(screen.getByRole('button',{name:new RegExp(name!)})).toBeTruthy();
  }
  fireEvent.change(search,{target:{value:'大腿伸展训练器'}});fireEvent.click(screen.getByRole('button',{name:/大腿伸展训练器/}));expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({id:123,isSystem:false}));
});
it('全部23种默认值按次数/计时保留用途，搬运只录实际公斤秒数且不自动乘二', () => {
  for(const e of exercises){
    const d=newRecordDraft(e),r=parseRecordDraft({...d,reps:e.recordMode==='reps'?'8':'',seconds:e.recordMode==='timed'?'30':'',weight:e.loadType==='external'?'20':d.weight},e.recordMode!);
    expect(r).toMatchObject({loadType:e.loadType,trainingPurpose:e.trainingPurpose,weightConvention:e.weightConvention});
    if(e.name.includes('农夫行走')){expect(r).toMatchObject({weight:20,durationSeconds:30,reps:null,cardioType:null,distanceMeters:null});expect(recordVolume(r)).toBe(0);expect(recordLabel(r)).toContain(e.name.startsWith('双手')?'单只重量':'总重量');}
    if(e.trainingPurpose!=='resistance'){expect(isStrengthRecord(r)).toBe(false);expect(recordVolume(r)).toBe(0);}
  }
});
it('行走计时表单支持公斤但不显示距离，灵活性不误导为心肺运动；导出保留单只与用途', () => {
  const carry=exercises.find(e=>e.name==='双手农夫行走（哑铃）')!;
  const draft={...newRecordDraft(carry),seconds:'30',weight:'20'};
  render(<RecordFields type="timed" value={draft} onChange={vi.fn()} />);
  expect(screen.getByLabelText('重量kg')).toHaveProperty('value','20');expect(screen.queryByLabelText(/距离/)).toBeNull();
  const r=parseRecordDraft(draft,'timed');
  const workout={id:1,startedAt:'2026-10-28T01:00:00Z',finishedAt:'2026-10-28T01:10:00Z',exercises:[{id:2,workoutId:1,exerciseId:carry.id,order:1,exercise:carry,sets:[{...r,id:3,workoutExerciseId:2,setNumber:1,completedAt:'2026-10-28T01:01:00Z'}]}]};
  const text=formatDayTraining('2026-10-28',[workout]);expect(text).toContain('单只重量');expect(text).toContain('30秒');expect(text).not.toContain('容量 600');
});
it('自定义记录方式按时长，不再把计时行走标成保持', () => {
  render(<ExerciseFormSheet editing={false} draft={exerciseDraft()} busy={false} onChange={vi.fn()} onSubmit={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByRole('option',{name:'按时长'})).toHaveProperty('value','timed');expect(screen.queryByRole('option',{name:'计时保持'})).toBeNull();
});
