-- 移除与唯一索引 TrainingDaySchedule_userId_date_key 同列的普通索引：
-- 唯一索引已可服务 (userId, date) 等值与范围查询，普通索引纯属额外写入与存储开销。
DROP INDEX IF EXISTS "TrainingDaySchedule_userId_date_idx";
