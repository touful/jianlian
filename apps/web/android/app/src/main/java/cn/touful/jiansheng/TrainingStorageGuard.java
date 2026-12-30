package cn.touful.jiansheng;

/** SharedPreferences失败会留下脏内存；确认整个文件重提交后才允许恢复读取。 */
final class TrainingStorageGuard {
    interface Commit { boolean run(); }
    interface Read { String run(); }
    private boolean uncertain;

    synchronized void write(Commit commit) {
        uncertain = true;
        if (!commit.run()) throw new IllegalStateException("Training storage write failed");
        uncertain = false;
    }

    synchronized void ensure(Commit recommit) {
        if (uncertain) write(recommit);
    }

    synchronized String read(Read read, Commit recommit) {
        ensure(recommit);
        return read.run();
    }
}
