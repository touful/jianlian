import type { ExerciseCategory } from './constants';
import { matchesProfile, SYSTEM_ALIASES } from './exercise-profile';

/** 增量补充目录：不重命名既有动作，避免拆散历史记录。 */
export const EXTRA_EXERCISES: ReadonlyArray<{ name: string; category: ExerciseCategory }> = [
  ...['上斜哑铃卧推', '下斜哑铃卧推', '史密斯卧推', '史密斯上斜卧推', '器械推胸', '蝴蝶机夹胸', '俯卧撑', '上斜哑铃飞鸟'].map(name => ({ name, category: '胸' as const })),
  ...['窄握高位下拉', '反握高位下拉', '胸托划船', 'T杠划船', '器械划船', '直臂下压', '反手引体向上', '单臂绳索划船', '宽握坐姿划船'].map(name => ({ name, category: '背' as const })),
  ...['器械推肩', '绳索侧平举', '器械侧平举', '反向蝴蝶机', '面拉', '阿诺德推举', '哑铃前平举', '哑铃耸肩'].map(name => ({ name, category: '肩' as const })),
  ...['前蹲', '哈克深蹲', '史密斯深蹲', '保加利亚分腿蹲', '哑铃箭步蹲', '杠铃臀推', '臀桥', '器械髋外展', '器械髋内收', '站姿提踵', '坐姿提踵', '高脚杯深蹲', '哑铃罗马尼亚硬拉', '相扑硬拉', '坐姿腿弯举', '单腿腿举'].map(name => ({ name, category: '腿' as const })),
  ...['上斜哑铃弯举', '牧师凳弯举', '绳索弯举', '集中弯举', '反握杠铃弯举', '器械弯举'].map(name => ({ name, category: '肱二头' as const })),
  ...['直杆下压', '过顶绳索臂屈伸', '仰卧杠铃臂屈伸', '单臂绳索下压', '哑铃颈后臂屈伸', '哑铃俯身臂屈伸'].map(name => ({ name, category: '肱三头' as const })),
  ...['绳索卷腹', '反向卷腹', '健腹轮', '仰卧举腿', '器械卷腹'].map(name => ({ name, category: '核心' as const })),
];

export function matchesExercise(name: string, query: string): boolean {
  return matchesProfile({ name, aliases: Object.hasOwn(SYSTEM_ALIASES, name) ? SYSTEM_ALIASES[name] : [] }, query);
}
