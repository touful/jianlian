/** 以服务端 ID 合并保存响应，读取和保存同时完成时也不会重复新增。 */
export function upsertById<T extends { id: number }>(list: T[], item: T): T[] {
  return list.some(row => row.id === item.id) ? list.map(row => row.id === item.id ? item : row) : [...list, item];
}
