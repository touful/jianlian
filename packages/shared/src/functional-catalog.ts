import type { SystemExerciseDefinition } from './exercise-profile';

/** 训练记录与计划查漏后的增量。仅指导新录入，不回填或重解释历史。
 * 搬运暂按时间+实际负重记录，不支持距离、不计公斤容量；双手单只/单手总重明确分开。
 * 动态活动度/协调按完成次数，静态拉伸与支撑按秒；不因身体部位归类成抗阻。
 */
type Row = readonly [name: string, category: SystemExerciseDefinition['category'], equipment: SystemExerciseDefinition['equipment'],
  recordMode: SystemExerciseDefinition['recordMode'], loadType: SystemExerciseDefinition['loadType'],
  trainingPurpose: SystemExerciseDefinition['trainingPurpose'], muscleTags: SystemExerciseDefinition['muscleTags'],
  aliases?: string[], weightConvention?: SystemExerciseDefinition['weightConvention']];
const rows: readonly Row[] = [
  ['大腿单腿蹬伸训练器', '腿', '固定器械', 'reps', 'external', 'resistance', ['股四头肌', '臀部'], ['单腿蹬伸训练器']],
  ['哈克提踵', '腿', '固定器械', 'reps', 'external', 'resistance', ['小腿'], ['哈克机提踵']],
  ['面墙前臂滑墙', '肩', '自重', 'reps', 'none', 'mobility', ['前锯肌', '肩袖'], ['前臂滑墙', '面墙滑臂']],
  ['哑铃反向腕弯举', '其他', '哑铃', 'reps', 'external', 'resistance', ['前臂'], ['哑铃伸腕'], 'perHand'],
  ['上斜凳胸托哑铃划船', '背', '哑铃', 'reps', 'external', 'resistance', ['上背', '背阔肌'], ['哑铃胸托划船', '上斜哑铃划船'], 'perHand'],
  ['徒手前后跨步回位', '腿', '自重', 'reps', 'none', 'balance', ['核心稳定', '臀部'], ['前后跨步回位']],
  ['徒手侧向跨步回位', '腿', '自重', 'reps', 'none', 'balance', ['核心稳定', '髋外展肌'], ['侧向跨步回位']],
  ['半跪姿髋屈肌拉伸', '腿', '自重', 'timed', 'none', 'mobility', ['髋屈肌'], ['半跪姿髂腰肌拉伸']],
  ['站姿股四头肌拉伸', '腿', '自重', 'timed', 'none', 'mobility', ['股四头肌']],
  ['仰卧腘绳肌拉伸', '腿', '自重', 'timed', 'none', 'mobility', ['腘绳肌']],
  ['跪姿踝背屈前移', '腿', '自重', 'reps', 'none', 'mobility', ['小腿'], ['膝触墙活动', '踝背屈活动']],
  ['90/90坐姿转髋', '腿', '自重', 'reps', 'none', 'mobility', ['臀部', '髋外展肌', '大腿内侧'], ['90/90转髋', '坐姿转髋']],
  ['侧卧开书式', '背', '自重', 'reps', 'none', 'mobility', ['上背', '胸肌'], ['开书式', '胸椎旋转']],
  ['双手农夫行走（哑铃）', '其他', '哑铃', 'timed', 'external', 'resistance', ['前臂', '核心稳定'], ['双手农夫行走', '农夫行走'], 'perHand'],
  ['单手农夫行走（哑铃）', '核心', '哑铃', 'timed', 'external', 'resistance', ['前臂', '核心稳定', '腹斜肌'], ['单手农夫行走', '行李箱行走'], 'total'],
  ['侧卧哑铃肩外旋', '肩', '哑铃', 'reps', 'external', 'resistance', ['肩袖'], ['侧卧肩外旋'], 'perHand'],
  ['哑铃腕弯举', '其他', '哑铃', 'reps', 'external', 'resistance', ['前臂'], ['哑铃屈腕'], 'perHand'],
  ['哥本哈根支撑（屈膝）', '核心', '自重', 'timed', 'bodyweight', 'resistance', ['大腿内侧', '腹斜肌', '核心稳定'], ['屈膝哥本哈根支撑', '短杠杆哥本哈根支撑']],
  ['健身球腿弯举', '腿', '健身球', 'reps', 'bodyweight', 'resistance', ['腘绳肌', '臀部'], ['瑞士球腿弯举']],
  ['反向北欧挺', '腿', '自重', 'reps', 'bodyweight', 'resistance', ['股四头肌'], ['反向北欧弯举']],
  ['半跪姿单臂地雷管推举', '肩', '杠铃', 'reps', 'external', 'resistance', ['肩前束', '前锯肌', '核心稳定'], ['半跪姿地雷管推举', '单臂地雷管推举']],
  ['腰带深蹲', '腿', '固定器械', 'reps', 'external', 'resistance', ['股四头肌', '臀部'], ['Belt squat']],
  ['钟摆深蹲', '腿', '固定器械', 'reps', 'external', 'resistance', ['股四头肌', '臀部'], ['钟摆深蹲机', 'Pendulum squat']],
];
export const FUNCTIONAL_CATALOG: ReadonlyArray<SystemExerciseDefinition> = rows.map(
  ([name, category, equipment, recordMode, loadType, trainingPurpose, muscleTags, aliases = [], weightConvention = 'unspecified']) =>
    ({ name, category, equipment, recordMode, cardioType: null, loadType, trainingPurpose, muscleTags: [...muscleTags], aliases: [...aliases], weightConvention }));
