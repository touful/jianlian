import type { ExerciseCategory, ExerciseEquipment } from './constants';
import type { LoadType, MuscleTag, SystemExerciseDefinition } from './exercise-profile';

/** OpenGym f049465c英文元数据的人工中文增量；不复用应用/指导/媒体。
 * 来源ID仅追溯。定义只指导新记录，既有262项及历史快照不更新。
 * 球/支点不等于外部负荷：俯卧撑/卷腹仍为自重；弹力带不填公斤。
 */
type Row = readonly [sourceId: string, name: string, category: ExerciseCategory, equipment: ExerciseEquipment,
  loadType: LoadType, muscleTags: readonly MuscleTag[], aliases?: readonly string[]];
const rows: readonly Row[] = [
  ['1254', '弹力带卧推', '胸', '弹力带', 'bandResistance', ['胸肌']],
  ['0974', '窄握弹力带下拉', '背', '弹力带', 'bandResistance', ['背阔肌']],
  ['0978', '弹力带前平举', '肩', '弹力带', 'bandResistance', ['肩前束']],
  ['0993', '弹力带反向飞鸟', '肩', '弹力带', 'bandResistance', ['肩后束', '上背']],
  ['0997', '弹力带推肩', '肩', '弹力带', 'bandResistance', ['肩前束', '肩中束']],
  ['0968', '交替弹力带弯举', '肱二头', '弹力带', 'bandResistance', ['肱二头肌']],
  ['0998', '弹力带侧向臂屈伸', '肱三头', '弹力带', 'bandResistance', ['肱三头肌']],
  ['1004', '弹力带深蹲', '腿', '弹力带', 'bandResistance', ['股四头肌', '臀部']],
  ['1010', '弹力带直腿硬拉', '腿', '弹力带', 'bandResistance', ['臀部', '腘绳肌', '下背']],
  ['0979', '弹力带抗旋转推举', '核心', '弹力带', 'bandResistance', ['核心稳定', '腹肌'], ['弹力带Pallof推举', '弹力带帕洛夫推举']],
  ['0970', '弹力带辅助引体向上', '背', '弹力带', 'bandAssistance', ['背阔肌']],
  ['3006', '坐姿弹力带髋外展', '腿', '弹力带', 'bandResistance', ['臀部', '髋外展肌']],
  ['1298', '单臂壶铃地板卧推', '胸', '壶铃', 'external', ['胸肌']],
  ['0541', '单臂壶铃划船', '背', '壶铃', 'external', ['上背', '背阔肌']],
  ['0539', '单臂壶铃侧向推举', '肩', '壶铃', 'external', ['肩前束', '肩中束']],
  ['0533', '壶铃前蹲', '腿', '壶铃', 'external', ['股四头肌', '臀部']],
  ['0535', '壶铃悬垂翻举', '腿', '壶铃', 'external', ['臀部', '腘绳肌']],
  ['0542', '单臂壶铃抓举', '肩', '壶铃', 'external', ['肩中束', '斜方肌']],
  ['0554', '壶铃风车', '核心', '壶铃', 'external', ['腹斜肌', '核心稳定']],
  ['0551', '壶铃土耳其起立（深蹲式）', '腿', '壶铃', 'external', ['臀部', '股四头肌', '核心稳定']],
  ['0271', '健身球卷腹', '核心', '健身球', 'bodyweight', ['腹肌'], ['瑞士球卷腹']],
  ['0650', '健身球收膝', '核心', '健身球', 'bodyweight', ['腹肌', '核心稳定']],
  ['0675', '健身球反向挺身', '腿', '健身球', 'bodyweight', ['臀部', '腘绳肌']],
  ['0655', '健身球俯卧撑', '胸', '健身球', 'bodyweight', ['胸肌']],
  ['1354', '药球过顶砸地', '背', '药球', 'external', ['上背', '核心稳定']],
  ['1302', '药球胸前传球', '胸', '药球', 'external', ['胸肌']],
  ['1701', '药球窄距俯卧撑', '肱三头', '药球', 'bodyweight', ['肱三头肌', '胸肌']],
  ['1307', '半球平衡球俯卧撑', '胸', '半球平衡球', 'bodyweight', ['胸肌'], ['BOSU俯卧撑']],
  ['1705', '半球平衡球深蹲', '腿', '半球平衡球', 'bodyweight', ['股四头肌', '臀部'], ['BOSU深蹲']],
  ['0811', '六角杠硬拉', '腿', '六角杠', 'external', ['臀部', '腘绳肌', '股四头肌'], ['陷阱杠硬拉', 'Trap bar deadlift']],
  ['0710', '侧卧髋外展', '腿', '自重', 'bodyweight', ['髋外展肌', '臀部']],
  ['0488', '罗马椅背伸', '背', '自重', 'bodyweight', ['下背', '臀部', '腘绳肌'], ['山羊挺身', '罗马椅挺身']],
];
export const OPENGYM_CATALOG: ReadonlyArray<SystemExerciseDefinition & { sourceId: string }> = rows.map(
  ([sourceId, name, category, equipment, loadType, muscleTags, aliases = []]) => ({
    sourceId, name, category, equipment, loadType, muscleTags: [...muscleTags], aliases: [...aliases],
    recordMode: 'reps', cardioType: null, trainingPurpose: 'resistance',
    weightConvention: loadType === 'external' ? 'total' : 'unspecified',
  }));
