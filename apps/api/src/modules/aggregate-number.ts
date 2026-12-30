import { HttpError } from '../plugins/error-handler';

/** PG SUM(int)返回bigint；JSON前显式转换，禁止溢出/BigInt序列化错误或静默精度丢失。 */
export function aggregateNumber(value: number | bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new HttpError('累计数据超过安全显示范围，请缩小查询范围', 400);
  return number;
}
