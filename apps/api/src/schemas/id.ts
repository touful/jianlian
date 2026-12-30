import { Type } from '@sinclair/typebox';

/** 数据库正ID为PG Int32；负本地引用仍使用完整JS安全整数范围。 */
export const DATABASE_ID_MAX = 2147483647;
export const databaseId = () => Type.Integer({ minimum: 1, maximum: DATABASE_ID_MAX });
export const idParamSchema = Type.Object({ id: databaseId() });
