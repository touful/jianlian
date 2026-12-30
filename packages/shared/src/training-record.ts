import { WEIGHT_MAX } from './constants';
import { LOAD_TYPES, TRAINING_PURPOSES, WEIGHT_CONVENTIONS, CONVENTION_LABELS, type LoadType, type TrainingPurpose, type WeightConvention } from './exercise-profile';
export const RECORD_STATISTICS_VERSION = 2;
export const VOLUME_DEFINITION = '仅抗阻用途次数记录的外部/附加kg×次数（含热身/未标注）；不含体重、助力、弹力带、未知负荷、计时或心肺。公斤口径沿用当次快照，不自动乘双侧' as const;
export const RECORD_TYPES = ['reps', 'timed', 'cardio'] as const;
export type RecordType = typeof RECORD_TYPES[number];
export const CARDIO_TYPES = ['running', 'walking', 'cycling', 'swimming', 'rowing', 'elliptical', 'stairs', 'rope'] as const;
export type CardioType = typeof CARDIO_TYPES[number];
export type SetRole = 'warmup' | 'work' | null;
export const CARDIO_META: Record<CardioType, { name: string; distance: boolean; meters?: boolean }> = {
  running: { name: '跑步', distance: true }, walking: { name: '步行', distance: true },
  cycling: { name: '骑行', distance: true }, swimming: { name: '游泳', distance: true, meters: true },
  rowing: { name: '划船机', distance: true, meters: true }, elliptical: { name: '椭圆机', distance: false },
  stairs: { name: '登阶/爬楼', distance: false }, rope: { name: '跳绳', distance: false },
};
export const TIMED_SYSTEM_NAMES = ['平板支撑', '侧桥', '靠墙静蹲'] as const;
export const CARDIO_SYSTEM = CARDIO_TYPES.map(cardioType => ({ name: CARDIO_META[cardioType].name, cardioType }));

/** 旧持久操作可不带recordType；只按原次数语义解释，不改原请求/回执指纹。 */
export interface RecordValues {
  recordType?: RecordType;
  /** 当次快照；旧请求允许缺省且不修改原文。null/缺省均未知，不套当前目录。 */
  loadType?: LoadType | null;
  trainingPurpose?: TrainingPurpose | null;
  weightConvention?: WeightConvention | null;
  resistanceNote?: string | null;
  weight: number | null;
  reps: number | null;
  durationSeconds?: number | null;
  setRole?: SetRole;
  rir?: number | null;
  cardioType?: CardioType | null;
  distanceMeters?: number | null;
  rpe?: number | null;
  averageHeartRate?: number | null;
  notes?: string | null;
  rounds?: number | null;
  workSeconds?: number | null;
  recoverySeconds?: number | null;
  count?: number | null;
  floors?: number | null;
}
export const recordTypeOf = (value: Pick<RecordValues, 'recordType'>): RecordType => value.recordType ?? 'reps';
const has = (value: unknown) => value !== null && value !== undefined;
const integer = (value: unknown, min: number, max: number) => Number.isInteger(value) && Number(value) >= min && Number(value) <= max;
/** Web、本机恢复及API共用语义验证；HTTP schema另验证原始JSON类型。 */
export function recordError(v: RecordValues): string | null {
  const type = recordTypeOf(v);
  if (!RECORD_TYPES.includes(type)) return '记录方式无效';
  if (has(v.weight) && (typeof v.weight !== 'number' || !Number.isFinite(v.weight) || v.weight < 0 || v.weight > WEIGHT_MAX)) return `负重需为0至${WEIGHT_MAX}kg`;
  if (has(v.setRole) && !['warmup', 'work'].includes(v.setRole!)) return '组标记无效';
  if (has(v.loadType) && !LOAD_TYPES.includes(v.loadType!) || has(v.trainingPurpose) && !TRAINING_PURPOSES.includes(v.trainingPurpose!) || has(v.weightConvention) && !WEIGHT_CONVENTIONS.includes(v.weightConvention!)) return '负荷或用途无效';
  if (has(v.resistanceNote) && (typeof v.resistanceNote !== 'string' || v.resistanceNote.length > 100)) return '阻力说明最多100字';
  if (v.loadType === 'none' || v.loadType === 'bandResistance' || v.loadType === 'bandAssistance') {
    if (has(v.weight) || v.weightConvention && v.weightConvention !== 'unspecified') return '该阻力不使用公斤数';
  } else if (v.loadType === 'bodyweight') {
    if (has(v.weight) && v.weight !== 0) return '附加重量请使用附加负重';
    if (v.weightConvention && v.weightConvention !== 'unspecified') return '自重不使用公斤口径';
  }
  if (type !== 'cardio' && v.trainingPurpose === 'cardio') return '心肺活动请使用心肺运动记录';
  if (type === 'reps') {
    if ((!has(v.loadType) && !has(v.weight)) || !integer(v.reps, 1, 999)) return '按次数记录需要1至999次，旧记录重量不得缺失';
    if (has(v.durationSeconds) || has(v.cardioType)) return '次数型不能记录秒数或有氧类型';
    if (has(v.rir) && !integer(v.rir, 0, 10)) return 'RIR需为0至10的整数，未知留空';
  } else {
    if (!integer(v.durationSeconds, 1, 86400) || has(v.reps) || has(v.rir)) return '计时/有氧需要1秒至24小时，次数和RIR须为空';
    if (type === 'timed' && has(v.cardioType)) return '静态计时不接受有氧类型';
    if (type === 'cardio') {
      if (!v.cardioType || !CARDIO_TYPES.includes(v.cardioType) || has(v.weight) || has(v.setRole) || v.loadType && v.loadType !== 'none' || v.trainingPurpose && v.trainingPurpose !== 'cardio' || has(v.resistanceNote) || v.weightConvention && v.weightConvention !== 'unspecified') return '有氧需要运动类型，不使用负重或组标记';
      if (has(v.distanceMeters) && (!CARDIO_META[v.cardioType].distance || typeof v.distanceMeters !== 'number' || !Number.isFinite(v.distanceMeters) || v.distanceMeters < 0 || v.distanceMeters > 1000000)) return '该项目距离无效（米）';
      if (has(v.count) && (v.cardioType !== 'rope' || !integer(v.count, 1, 1000000))) return '仅跳绳可记录实际次数';
      if (has(v.floors) && (v.cardioType !== 'stairs' || !integer(v.floors, 1, 10000))) return '仅爬楼可记录实际层数';
      if (has(v.rpe) && (typeof v.rpe !== 'number' || !Number.isFinite(v.rpe) || v.rpe < 1 || v.rpe > 10)) return '有氧RPE需为1至10';
      if (has(v.averageHeartRate) && !integer(v.averageHeartRate, 20, 250)) return '平均心率需为20至250，未知留空';
      if (has(v.notes) && (typeof v.notes !== 'string' || v.notes.length > 500)) return '实际备注最多500字符';
      if ([v.rounds, v.workSeconds, v.recoverySeconds].some(has)) {
        if (!integer(v.rounds, 1, 1000) || !integer(v.workSeconds, 1, 86400) || !integer(v.recoverySeconds, 0, 86400)) return '间歇需填写实际完成轮数、每轮工作与恢复秒数';
        if (v.rounds! * (v.workSeconds! + v.recoverySeconds!) > v.durationSeconds!) return '总时长不能少于实际完成间歇段合计';
      }
      return null;
    }
  }
  if ([v.distanceMeters, v.rpe, v.averageHeartRate, v.notes, v.rounds, v.workSeconds, v.recoverySeconds, v.count, v.floors].some(has)) return '非有氧记录不接受有氧字段';
  return null;
}
export function normalizedRecord(v: RecordValues): Required<RecordValues> {
  return { recordType: recordTypeOf(v), loadType: v.loadType ?? null, trainingPurpose: v.trainingPurpose ?? null,
    weightConvention: v.weightConvention ?? null, resistanceNote: v.resistanceNote ?? null, weight: v.weight ?? null, reps: v.reps ?? null, durationSeconds: v.durationSeconds ?? null,
    setRole: v.setRole ?? null, rir: v.rir ?? null, cardioType: v.cardioType ?? null, distanceMeters: v.distanceMeters ?? null,
    rpe: v.rpe ?? null, averageHeartRate: v.averageHeartRate ?? null, notes: v.notes ?? null, rounds: v.rounds ?? null,
    workSeconds: v.workSeconds ?? null, recoverySeconds: v.recoverySeconds ?? null, count: v.count ?? null, floors: v.floors ?? null };
}
export function formatDuration(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds)), h = Math.floor(value / 3600), m = Math.floor(value / 60) % 60, s = value % 60;
  return `${h ? `${h}时` : ''}${m ? `${m}分` : ''}${s || !h && !m ? `${s}秒` : ''}`;
}
export function cardioPace(v: Pick<RecordValues, 'durationSeconds' | 'distanceMeters' | 'cardioType'>): string | null {
  if (!v.durationSeconds || !v.distanceMeters || v.distanceMeters <= 0 || !v.cardioType) return null;
  if (['running', 'walking', 'swimming'].includes(v.cardioType)) {
    const unit = v.cardioType === 'swimming' ? 100 : 1000;
    return `${formatDuration(Math.round(v.durationSeconds / v.distanceMeters * unit))}/${unit === 100 ? '100米' : '公里'}`;
  }
  return `${(v.distanceMeters / v.durationSeconds * 3.6).toFixed(1)} km/h`;
}
export function formatDistance(meters: number, type?: CardioType | null): string {
  return `${(type && CARDIO_META[type].meters ? meters : meters / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 3 })} ${type && CARDIO_META[type].meters ? '米' : 'km'}`;
}
export function recordLabel(v: RecordValues): string {
  const type = recordTypeOf(v), quality = v.setRole === 'warmup' ? ' · 热身' : v.setRole === 'work' ? ' · 工作组' : '';
  if (type === 'reps') return `${loadLabel(v)} × ${v.reps} 次${quality}${purposeLabel(v)}`;
  if (type === 'timed') return `${formatDuration(v.durationSeconds ?? 0)}${v.loadType === 'none' ? '' : ` · ${loadLabel(v)}`}${quality}${purposeLabel(v)}`;
  return `${v.cardioType ? CARDIO_META[v.cardioType].name : '有氧'} · ${formatDuration(v.durationSeconds ?? 0)}${v.distanceMeters != null ? ` · ${formatDistance(v.distanceMeters, v.cardioType)}` : ''}${v.count != null ? ` · ${v.count}次` : ''}${v.floors != null ? ` · ${v.floors}层` : ''}${v.rounds ? ` · ${v.rounds}轮（工作${formatDuration(v.workSeconds!)}＋恢复${formatDuration(v.recoverySeconds!)}）` : ''}${v.rpe != null ? ` · RPE ${v.rpe}` : ''}${v.averageHeartRate != null ? ` · 均心率${v.averageHeartRate}` : ''}`;
}
export function isStrengthRecord(v: RecordValues): boolean { return recordTypeOf(v) !== 'cardio' && v.trainingPurpose === 'resistance'; }
export function hasVolume(v: RecordValues): boolean { return recordTypeOf(v) === 'reps' && isStrengthRecord(v) && ['external', 'added'].includes(v.loadType ?? '') && v.weight != null; }
export function recordVolume(v: RecordValues): number { return hasVolume(v) ? v.weight! * (v.reps ?? 0) : 0; }
export function loadLabel(v: RecordValues): string {
  const kg = v.weight == null ? '未记录' : `${v.weight} kg`;
  const convention = v.weightConvention && v.weightConvention !== 'unspecified' ? `（${CONVENTION_LABELS[v.weightConvention]}）` : '';
  switch (v.loadType) {
    case 'external': return `负重 ${kg}${convention}`;
    case 'added': return `附加 ${kg}${convention}`;
    case 'assistance': return `辅助 ${kg}${convention}`;
    case 'bodyweight': return v.weight === 0 ? '自重（无附加）' : '自重（附加未记）';
    case 'bandResistance': return `弹力带阻力${v.resistanceNote ? ` · ${v.resistanceNote}` : '未记录'}`;
    case 'bandAssistance': return `弹力带助力${v.resistanceNote ? ` · ${v.resistanceNote}` : '未记录'}`;
    case 'none': return '不计负荷';
    default: return v.weight == null ? '负荷未记录' : `记录重量 ${kg}（含义未知）`;
  }
}
function purposeLabel(v: RecordValues): string {
  return v.trainingPurpose === 'mobility' ? ' · 柔韧/活动度' : v.trainingPurpose === 'balance' ? ' · 平衡/控制' : v.trainingPurpose === 'unknown' || !v.trainingPurpose ? ' · 用途未明确' : '';
}
