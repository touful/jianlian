import type { RecordType, CardioType } from './training-record';
import type { ExerciseCategory, ExerciseEquipment } from './constants';
import { OPENGYM_CATALOG } from './opengym-catalog';
import { FUNCTIONAL_CATALOG } from './functional-catalog';

export const LOAD_TYPES = ['external', 'bodyweight', 'added', 'assistance', 'bandResistance', 'bandAssistance', 'none', 'unknown'] as const;
export type LoadType = typeof LOAD_TYPES[number];
export const TRAINING_PURPOSES = ['resistance', 'cardio', 'mobility', 'balance', 'unknown'] as const;
export type TrainingPurpose = typeof TRAINING_PURPOSES[number];
export const WEIGHT_CONVENTIONS = ['unspecified', 'total', 'perHand', 'perSide', 'stack'] as const;
export type WeightConvention = typeof WEIGHT_CONVENTIONS[number];
export const MUSCLE_TAGS = ['胸肌', '背阔肌', '上背', '斜方肌', '下背', '肩前束', '肩中束', '肩后束', '肩袖', '前锯肌', '肱二头肌', '肱三头肌', '前臂', '臀部', '股四头肌', '腘绳肌', '大腿内侧', '髋外展肌', '小腿', '胫骨前肌', '腹肌', '腹斜肌', '核心稳定', '髋屈肌'] as const;
export type MuscleTag = typeof MUSCLE_TAGS[number];
export const LOAD_LABELS: Record<LoadType, string> = { external: '外部负重', bodyweight: '自重', added: '附加负重', assistance: '辅助重量', bandResistance: '弹力带阻力', bandAssistance: '弹力带助力', none: '不适用', unknown: '负荷未知' };
export const PURPOSE_LABELS: Record<TrainingPurpose, string> = { resistance: '抗阻训练', cardio: '心肺活动', mobility: '柔韧与活动度', balance: '平衡与身体控制', unknown: '用途未明确' };
export const CONVENTION_LABELS: Record<WeightConvention, string> = { unspecified: '沿用个人口径', total: '总重量', perHand: '单只重量', perSide: '单侧重量', stack: '器械配重示数' };
export interface ExerciseProfile {
  muscleTags: MuscleTag[];
  aliases: string[];
  loadType: LoadType;
  trainingPurpose: TrainingPurpose;
  weightConvention: WeightConvention;
}
export const UNKNOWN_PROFILE: ExerciseProfile = { muscleTags: [], aliases: [], loadType: 'unknown', trainingPurpose: 'unknown', weightConvention: 'unspecified' };
export function profileOf(value: Partial<ExerciseProfile>): ExerciseProfile {
  return { muscleTags: value.muscleTags ?? [], aliases: value.aliases ?? [], loadType: value.loadType ?? 'unknown', trainingPurpose: value.trainingPurpose ?? 'unknown', weightConvention: value.weightConvention ?? 'unspecified' };
}
export function profileError(value: ExerciseProfile, mode: RecordType): string | null {
  if (!LOAD_TYPES.includes(value.loadType) || !TRAINING_PURPOSES.includes(value.trainingPurpose) || !WEIGHT_CONVENTIONS.includes(value.weightConvention)) return '负荷或用途设置无效';
  if (value.muscleTags.length > MUSCLE_TAGS.length || new Set(value.muscleTags).size !== value.muscleTags.length || value.muscleTags.some(t => !MUSCLE_TAGS.includes(t))) return '肌肉标签无效';
  if (value.aliases.length > 8 || new Set(value.aliases).size !== value.aliases.length || value.aliases.some(a => typeof a !== 'string' || !a.trim() || a.length > 50)) return '别名最多8个，每个1至50字';
  if (mode === 'cardio' ? value.trainingPurpose !== 'cardio' || value.loadType !== 'none' : value.trainingPurpose === 'cardio') return '心肺用途请使用心肺运动记录';
  if (!['external', 'added', 'assistance', 'unknown'].includes(value.loadType) && value.weightConvention !== 'unspecified') return '该负荷不使用公斤口径';
  return null;
}
export interface SystemExerciseDefinition extends ExerciseProfile {
  name: string; category: ExerciseCategory; equipment: ExerciseEquipment; recordMode: RecordType; cardioType: CardioType | null;
}

/** 只用于构建目录/迁移的逐项映射，不在运行时按名称猜测实际记录。组内每项均经定义核对。 */
const muscleGroups: ReadonlyArray<readonly [string, string]> = [
  ['胸肌', '卧推|上斜卧推|哑铃卧推|哑铃飞鸟|绳索夹胸|上斜哑铃卧推|下斜哑铃卧推|史密斯卧推|史密斯上斜卧推|器械推胸|蝴蝶机夹胸|俯卧撑|上斜哑铃飞鸟|上斜器械推胸|下斜杠铃卧推|宽握杠铃卧推|史密斯下斜卧推|绳索卧推|上斜绳索卧推|下斜绳索卧推|低位绳索夹胸|高位绳索夹胸|仰卧绳索飞鸟|下斜哑铃飞鸟|对握哑铃卧推|单臂哑铃卧推|上斜单臂哑铃卧推|下斜器械推胸|辅助双杠臂屈伸|双杠臂屈伸（胸）|宽距俯卧撑|弓箭俯卧撑|墙壁俯卧撑|悬吊俯卧撑|跪姿俯卧撑'],
  ['背阔肌', '引体向上|高位下拉|窄握高位下拉|反握高位下拉|直臂下压|反手引体向上|辅助引体向上|对握引体向上|宽握引体向上|弓箭引体向上|单臂绳索下拉|对握高位下拉|器械高位下拉|器械上拉|哑铃上拉'],
  ['上背|背阔肌', '杠铃划船|坐姿划船|单臂哑铃划船|胸托划船|T杠划船|器械划船|单臂绳索划船|宽握坐姿划船|悬吊划船|反握杠铃划船|潘德雷划船|史密斯划船|单臂杠铃划船|双臂哑铃划船|绳索对握划船|高位绳索划船|高位器械划船|单臂器械划船|弹力带划船'],
  ['斜方肌|上背', '肩胛引体向上|上斜俯卧哑铃Y举|上斜俯卧哑铃T举'],
  ['下背', '器械背伸'],
  ['肩前束|肩中束', '杠铃推举|哑铃推举|器械推肩|阿诺德推举|上斜器械推肩|单臂哑铃推举|站姿哑铃推举|绳索推肩|史密斯推肩|单臂器械推肩'],
  ['肩前束', '哑铃前平举|杠铃前平举|绳索前平举'],
  ['肩中束', '侧平举|绳索侧平举|器械侧平举|坐姿哑铃侧平举|支撑单臂哑铃侧平举|杠铃直立划船|哑铃直立划船|绳索直立划船'],
  ['肩后束|上背', '俯身飞鸟|反向蝴蝶机|面拉|绳索反向飞鸟|上斜俯卧哑铃飞鸟'],
  ['斜方肌', '哑铃耸肩|杠铃耸肩|史密斯耸肩|绳索耸肩|器械耸肩'],
  ['股四头肌|臀部', '深蹲|腿举|前蹲|哈克深蹲|史密斯深蹲|保加利亚分腿蹲|哑铃箭步蹲|高脚杯深蹲|单腿腿举|倒蹬腿举|杠铃箱式深蹲|高杠深蹲|低杠深蹲|泽奇深蹲|杠铃过顶深蹲|史密斯相扑深蹲|史密斯哈克深蹲|史密斯前蹲|杠铃箭步蹲|杠铃后撤箭步蹲|杠铃侧弓步|哑铃登阶|杠铃登阶|悬吊分腿蹲|手枪深蹲|徒手深蹲|壶铃高脚杯深蹲'],
  ['股四头肌', '腿屈伸|靠墙静蹲'],
  ['腘绳肌', '腿弯举|坐姿腿弯举|跪姿器械腿弯举|北欧腿弯举'],
  ['臀部|腘绳肌', '罗马尼亚硬拉|硬拉|哑铃罗马尼亚硬拉|相扑硬拉|杠铃早安式|架上硬拉|杠铃直腿硬拉|哑铃硬拉|单腿哑铃硬拉|史密斯硬拉|绳索拉臀|器械反向挺身|壶铃硬拉|壶铃摆荡'],
  ['臀部', '杠铃臀推|臀桥|绳索后踢腿'],
  ['臀部|髋外展肌', '器械髋外展|弹力带侧向走'],
  ['大腿内侧', '器械髋内收|绳索髋内收'],
  ['小腿', '站姿提踵|坐姿提踵|杠铃站姿提踵|哑铃站姿提踵|史密斯站姿提踵|腿举机提踵|单腿哑铃提踵|自重站姿提踵|站姿小腿拉伸'],
  ['肱二头肌', '杠铃弯举|哑铃弯举|上斜哑铃弯举|牧师凳弯举|绳索弯举|集中弯举|器械弯举|曲杆弯举|窄握曲杆弯举|曲杆蜘蛛弯举|哑铃牧师凳弯举|绳索牧师凳弯举|单臂绳索弯举|高位绳索弯举|交替哑铃弯举|坐姿哑铃弯举|杠铃拖曳弯举'],
  ['肱二头肌|前臂', '锤式弯举|反握杠铃弯举|反握曲杆弯举|绳索锤式弯举|反握绳索弯举|上斜哑铃锤式弯举|交叉哑铃锤式弯举|佐特曼弯举'],
  ['肱三头肌', '绳索下压|窄距卧推|臂屈伸|直杆下压|过顶绳索臂屈伸|仰卧杠铃臂屈伸|单臂绳索下压|哑铃颈后臂屈伸|哑铃俯身臂屈伸|V杆下压|反握绳索下压|仰卧绳索臂屈伸|上斜绳索臂屈伸|单臂过顶绳索臂屈伸|仰卧哑铃臂屈伸|站姿哑铃臂屈伸|上斜曲杆臂屈伸|坐姿曲杆臂屈伸|史密斯窄距卧推|器械臂屈伸|器械下压臂屈伸|凳上臂屈伸|吊环臂屈伸'],
  ['腹肌', '卷腹|悬垂举腿|绳索卷腹|反向卷腹|仰卧举腿|器械卷腹|绳索反向卷腹|坐姿绳索卷腹|悬垂提膝|双杠举腿|屈膝卷腹'],
  ['腹斜肌', '自行车卷腹|交替触踝卷腹|侧卷腹|俄罗斯转体|绳索伐木|绳索侧屈|哑铃侧屈|侧桥'],
  ['核心稳定|腹肌', '平板支撑|健腹轮|杠铃滚腹|平板支撑交替拍肩|死虫式|绳索抗旋转推举（Pallof推举）'],
  ['核心稳定|下背|臀部', '鸟狗式'],
  ['前臂', '杠铃腕弯举|反握杠铃腕弯举|绳索腕弯举|反握绳索腕弯举|史密斯腕弯举|器械握力训练|自重悬垂|农夫静态持握（哑铃）'],
  ['肩袖', '绳索肩外旋|弹力带肩外旋'], ['前锯肌', '肩胛俯卧撑'], ['胫骨前肌', '靠墙胫骨前肌抬脚尖'],
  ['核心稳定|髋外展肌', '单腿站立'],
  ['', '跑步|步行|骑行|游泳|划船机|椭圆机|登阶/爬楼|跳绳'],
];
export const SYSTEM_MUSCLES: Readonly<Record<string, MuscleTag[]>> = (() => {
  const rows: Array<[string, MuscleTag[]]> = muscleGroups.flatMap(([tags, names]) => names.split('|').map((n): [string, MuscleTag[]] => [n, tags ? tags.split('|') as MuscleTag[] : []]));
  if (new Set(rows.map(([name]) => name)).size !== rows.length) throw new Error('系统肌肉映射有重复项');
  return Object.fromEntries([...rows, ...[...OPENGYM_CATALOG, ...FUNCTIONAL_CATALOG].map(e => [e.name, [...e.muscleTags]])]);
})();
export const SYSTEM_ALIASES: Readonly<Record<string, string[]>> = {
  ...Object.fromEntries([...OPENGYM_CATALOG, ...FUNCTIONAL_CATALOG].map(e => [e.name, [...e.aliases]])),
  '卧推': ['平板卧推'], '蝴蝶机夹胸': ['器械飞鸟', '夹胸机'], '反向蝴蝶机': ['反向飞鸟', '器械后束飞鸟'], 'T杠划船': ['T杆划船', '地雷管划船'],
  '高位下拉': ['下拉'], '面拉': ['绳索面拉'], '器械髋外展': ['腿外展', '开腿'], '器械髋内收': ['腿内收', '夹腿'], '绳索髋内收': ['绳索夹腿'],
  '杠铃臀推': ['臀推'], '健腹轮': ['腹肌轮'], '绳索抗旋转推举（Pallof推举）': ['Pallof press', '帕洛夫推举', '抗旋转推举'], '靠墙胫骨前肌抬脚尖': ['胫骨前肌提踵', '抬脚尖'],
};
/** 杠铃仅作滚轮/支点，不以滚动器具质量当外部负重；旧数字含义不能证明。 */
export const LEGACY_LOAD_OVERRIDES: Readonly<Record<string, LoadType>> = { '杠铃滚腹': 'unknown' };
const muscleWords: Partial<Record<MuscleTag, string[]>> = { '前臂': ['小臂'], '腹肌': ['腹直肌'], '肩后束': ['后肩', '后束'], '斜方肌': ['斜方'], '下背': ['腰背', '竖脊肌'], '臀部': ['臀肌'], '大腿内侧': ['内收肌'], '小腿': ['腓肠肌', '比目鱼肌'], '髋屈肌': ['髂腰肌'] };
const normWord = (s: string) => s.toLocaleLowerCase().replace(/\s+/g, '');
const profileWordsCache = new WeakMap<
  object,
  { name: string; aliases?: string[]; muscleTags?: MuscleTag[]; words: string[] }
>();

function getNormalizedWords(value: { name: string } & Partial<Pick<ExerciseProfile, 'muscleTags' | 'aliases'>>): string[] {
  const cached = profileWordsCache.get(value);
  if (
    cached &&
    cached.name === value.name &&
    cached.aliases === value.aliases &&
    cached.muscleTags === value.muscleTags
  ) {
    return cached.words;
  }
  const words = [
    value.name,
    ...(value.aliases ?? []),
    ...(value.muscleTags ?? []).flatMap(t => [t, ...(muscleWords[t] ?? [])]),
  ].map(normWord);
  profileWordsCache.set(value, { name: value.name, aliases: value.aliases, muscleTags: value.muscleTags, words });
  return words;
}

/** 名称检索可独立工作；肌肉/别名仅来自显式资料。私人同名不套系统标签。支持空格分词组合筛选。 */
export function matchesProfile(value: { name: string } & Partial<Pick<ExerciseProfile, 'muscleTags' | 'aliases'>>, query: string): boolean {
  const q = normWord(query);
  if (!q) return true;
  const words = getNormalizedWords(value);
  if (words.some(word => word.includes(q))) return true;
  const tokens = query.trim().split(/\s+/).map(normWord).filter(Boolean);
  return tokens.length > 1 && tokens.every(token => words.some(word => word.includes(token)));
}

/** 新项不覆盖哑铃高脚杯深蹲、固定器械提踵等旧定义。 */
export const NEW_SYSTEM_EXERCISES: ReadonlyArray<Pick<SystemExerciseDefinition, 'name' | 'category' | 'equipment' | 'recordMode' | 'cardioType' | 'loadType' | 'trainingPurpose' | 'weightConvention'>> = [
  ['绳索肩外旋','肩','绳索','reps','external','resistance'], ['弹力带肩外旋','肩','弹力带','reps','bandResistance','resistance'],
  ['肩胛俯卧撑','肩','自重','reps','bodyweight','resistance'], ['死虫式','核心','自重','reps','bodyweight','resistance'], ['鸟狗式','核心','自重','reps','bodyweight','resistance'],
  ['绳索抗旋转推举（Pallof推举）','核心','绳索','reps','external','resistance'], ['靠墙胫骨前肌抬脚尖','腿','自重','reps','bodyweight','resistance'],
  ['自重悬垂','其他','自重','timed','bodyweight','resistance'], ['农夫静态持握（哑铃）','其他','哑铃','timed','external','resistance'],
  ['徒手深蹲','腿','自重','reps','bodyweight','resistance'], ['跪姿俯卧撑','胸','自重','reps','bodyweight','resistance'], ['自重站姿提踵','腿','自重','reps','bodyweight','resistance'],
  ['弹力带划船','背','弹力带','reps','bandResistance','resistance'], ['弹力带侧向走','腿','弹力带','reps','bandResistance','resistance'],
  ['壶铃高脚杯深蹲','腿','壶铃','reps','external','resistance'], ['壶铃硬拉','腿','壶铃','reps','external','resistance'], ['壶铃摆荡','腿','壶铃','reps','external','resistance'],
  ['单腿站立','腿','自重','timed','none','balance'], ['站姿小腿拉伸','腿','自重','timed','none','mobility'],
].map(([name,category,equipment,recordMode,loadType,trainingPurpose]) => ({ name: name!, category: category as ExerciseCategory, equipment: equipment as ExerciseEquipment,
  recordMode: recordMode as RecordType, cardioType: null, loadType: loadType as LoadType, trainingPurpose: trainingPurpose as TrainingPurpose,
  weightConvention: equipment === '壶铃' ? 'total' : name === '农夫静态持握（哑铃）' ? 'perHand' : 'unspecified' }));

export function systemProfile(name: string, equipment: ExerciseEquipment, mode: RecordType): ExerciseProfile {
  if (!Object.hasOwn(SYSTEM_MUSCLES, name)) throw new Error(`系统动作缺少逐项分类: ${name}`);
  const explicit = NEW_SYSTEM_EXERCISES.find(e => e.name === name) ?? OPENGYM_CATALOG.find(e => e.name === name) ?? FUNCTIONAL_CATALOG.find(e => e.name === name);
  const loadType: LoadType = explicit?.loadType ?? (name === '杠铃滚腹' ? 'bodyweight' : mode === 'cardio' ? 'none' : ['辅助引体向上', '辅助双杠臂屈伸'].includes(name) ? 'assistance' : ['自重','悬吊'].includes(equipment) ? 'bodyweight' : 'external');
  return { muscleTags: [...SYSTEM_MUSCLES[name]!], aliases: Object.hasOwn(SYSTEM_ALIASES, name) ? [...SYSTEM_ALIASES[name]!] : [], loadType,
    trainingPurpose: explicit?.trainingPurpose ?? (mode === 'cardio' ? 'cardio' : 'resistance'), weightConvention: explicit?.weightConvention ?? (loadType === 'assistance' ? 'stack' : 'unspecified') };
}
