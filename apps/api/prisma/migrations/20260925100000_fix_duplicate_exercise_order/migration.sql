-- 修复旧算法（count+1）遗留的训练动作序号重复：删除中间动作后新增会得到与既有序号相同的 order。
-- 按现有顺序（order, id）确定性重排为连续值；前端按 order 升序展示，重排不改变可感知顺序。
UPDATE "WorkoutExercise" AS we
SET "order" = sub.rn
FROM (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY "workoutId" ORDER BY "order", id) AS rn
  FROM "WorkoutExercise"
) AS sub
WHERE we.id = sub.id AND we."order" IS DISTINCT FROM sub.rn;
