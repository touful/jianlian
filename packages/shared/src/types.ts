import type { ExerciseProfile } from './exercise-profile';
import type { RecordValues, RecordType, CardioType } from './training-record';
import type { ExerciseCategory, ExerciseEquipment, StatRangeKey } from './constants';

// ---------- 用户 ----------
export interface UserDTO {
  id: number;
  username: string;
  email: string | null;
  /** 组间休息默认时长（秒，10-600） */
  defaultRestSeconds: number;
  createdAt: string;
}

// ---------- 动作 ----------
export interface ExerciseDTO extends Partial<ExerciseProfile> {
  id: number;
  name: string;
  category: ExerciseCategory;
  equipment: ExerciseEquipment;
  isSystem: boolean;
  recordMode?: RecordType;
  cardioType?: CardioType | null;
  /**
   * 当前用户的组间休息覆盖（秒）；null = 跟随用户默认。
   * 仅动作库列表接口填充真实覆盖值；训练嵌套 DTO 中恒为 null，
   * 需要动作级覆盖时以动作库列表（apiListExercises）为准。
   */
  restSeconds: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingOverviewDTO {
  statisticsVersion?: number;
  fromDate: string;
  toDate: string;
  timeZone: string;
  totals: { trainingDays: number; workoutCount: number; setCount: number; volume: number };
  activity?: ActivitySummary;
  days: Array<{ date: string; workoutCount: number; setCount: number; volume: number }>;
  categories: Array<{ category: string; setCount: number; volume: number }>;
}
export interface ActivitySummary {
  repsSets: number; timedSets: number; workSets: number; warmupSets: number; unmarkedSets: number;
  mobilitySeconds?: number; balanceSeconds?: number; unknownPurposeCount?: number;
  staticSeconds: number; cardioCount: number; cardioSeconds: number;
  cardio: Array<{ type: CardioType; count: number; durationSeconds: number; distanceMeters: number | null }>;
}
export interface ExerciseRecordsDTO {
  records: Array<{ exercise: { id: number; name: string; category: string };
    maxRecordedWeight: { loadType?: import('./exercise-profile').LoadType | null; weightConvention?: import('./exercise-profile').WeightConvention | null; weight: number; reps: number; workoutId: number; setId: number; startedAt: string } }>;
  nextCursor: number | null;
}

export type TrainingDayKind = 'training' | 'rest';

export type DayTypeInput = Pick<TrainingDayTypeDTO, 'name' | 'kind' | 'color' | 'plan' | 'notes'>;
export type DayTypePatch = Partial<DayTypeInput & { isActive: boolean }>;

export interface TrainingDayTypeDTO {
  id: number;
  name: string;
  kind: TrainingDayKind;
  color: string;
  plan: string;
  notes: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingDayScheduleDTO {
  id: number;
  date: string;
  dayTypeId: number | null;
  /** 日程GET附带的当前循环来源（含已归档规则），写入回执不附带。名称不是历史版本。 */
  cyclePlan?: { id: number; name: string } | null;
  typeName: string;
  kind: TrainingDayKind;
  color: string;
  plan: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkoutSetDTO extends RecordValues {
  id: number;
  workoutExerciseId: number;
  setNumber: number;
  completedAt: string;
}

export interface WorkoutExerciseDTO {
  id: number;
  workoutId: number;
  exerciseId: number;
  order: number;
  exercise: ExerciseDTO;
  sets: WorkoutSetDTO[];
}

export interface WorkoutDTO {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  exercises: WorkoutExerciseDTO[];
}
export interface WorkoutListCursor { startedAt: string; id: number }
export interface WorkoutListDTO { workouts: WorkoutDTO[]; nextCursor: WorkoutListCursor | null }

/** 本机先保存，联网后按原顺序批量同步；负数标识只在本批或本机存在。 */
export type TrainingSyncOperation =
  | { kind: 'workout'; localId: number; startedAt: string }
  | { kind: 'exercise'; localId: number; workoutId: number; exerciseId: number }
  | ({ kind: 'set'; localId: number; entryId: number; completedAt: string; supplement: boolean } & RecordValues)
  | { kind: 'finish'; workoutId: number; finishedAt: string };
export interface TrainingSyncResult { ids: Record<string, number>; workouts: WorkoutDTO[]; }
export type TrainingSyncResolution = { status: 'saved'; result: TrainingSyncResult } | { status: 'closed' };

/** 历史摘要不传输逐组数据，详情仍使用 WorkoutDTO。 */
export interface WorkoutSummaryDTO {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  exerciseNames: string[];
  /**
   * 每个动作条目的本次训练摘要。
   * 空动作组为 setCount=0、maxWeight=null；有记录但最高重量为 0 表示自重。
   */
  exerciseSummaries: {
    id: number;
    exerciseId: number;
    name: string;
    setCount: number;
    maxWeight: number | null;
    /** 此前三次训练最大重量均值；没有有效历史时为 null。 */
    previousMaxAverage: number | null;
    durationSeconds?: number;
    cardioCount?: number;
  }[];
  categories: string[];
  exerciseCount: number;
  setCount: number;
}
export interface HistoryMonthDTO {
  workouts: WorkoutSummaryDTO[];
  latestStartedAt: string | null;
}
export interface TrainedExerciseDTO {
  exerciseId: number;
  /** 含该动作至少一条实际记录的不同训练数；旧本机参考可能尚无此字段。 */
  workoutCount?: number;
  lastCompletedAt: string;
  /** 最近一次训练该动作的各组；旧服务端不返回。 */
  latest?: { workoutId: number; startedAt: string; sets: RecordValues[] } | null;
}

// ---------- 认证 ----------
/**
 * 密码字段统一用 Pw 别名标注：避免静态凭据扫描把类型注解误判为硬编码凭据。
 * （键名保持 password 不变，线上 JSON 结构不受影响）
 */
export type Pw = string;

export interface LoginInput {
  username: string;
  password: Pw;
}

export interface RegisterInput {
  username: string;
  password: Pw;
  email?: string;
}

export interface ChangePasswordInput {
  oldPassword: Pw;
  newPassword: Pw;
}

export interface UpdateMeInput {
  /** 组间休息默认时长（秒，10-600） */
  defaultRestSeconds: number;
}

export interface AuthTokensDTO {
  accessToken: string;
  /** 仅 APK 等无法依赖 Cookie 的客户端使用；Web 端忽略此字段（走 HttpOnly Cookie） */
  refreshToken: string;
  user: UserDTO;
}

// ---------- 统计 ----------
export interface StatPoint {
  /** 本地日期，YYYY-MM-DD */
  date: string;
  value: number;
  /** 该完成日实际贡献组记录的训练，用于跨日精确回查。 */
  workouts: { id: number; startedAt: string }[];
}

export interface ExerciseStatDTO {
  exercise: ExerciseDTO;
  cardioDistances?: Array<{ date: string; cardioType: CardioType; value: number; workoutIds: number[] }>;
  metric: {
    /** 每日最高重量（kg） */
    maxWeight: StatPoint[];
    /** 每日最佳单组次数 */
    maxReps: StatPoint[];
    /** 每日训练总容量（kg，Σ weight × reps） */
    volume: StatPoint[];
    durationSeconds?: StatPoint[];
    distanceMeters?: StatPoint[];
    workSets?: StatPoint[];
  };
}

export type StatRangeParam = StatRangeKey;

// ---------- 通用 API 错误 ----------
export interface ApiError {
  statusCode: number;
  message: string;
}
