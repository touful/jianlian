import axios from 'axios';
import type { WorkoutDTO } from '@jiansheng/shared';
import { apiGetWorkout } from '../api';

/** 独立核对服务器现态：不经读取缓存或本机回退；404（已删除或不属于本人）返回null。 */
export async function getWorkoutIfExists(id: number): Promise<WorkoutDTO | null> {
  try { return await apiGetWorkout(id, { uncached: true }); }
  catch (error) { if (axios.isAxiosError(error) && error.response?.status === 404) return null; throw error; }
}
