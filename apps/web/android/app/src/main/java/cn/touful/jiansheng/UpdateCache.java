package cn.touful.jiansheng;

import java.io.File;
import java.io.IOException;
import java.util.concurrent.atomic.AtomicBoolean;
import static cn.touful.jiansheng.UpdateManifest.require;

/** 调用者已持有进程级更新锁，只清理本应用更新目录内的普通文件。 */
final class UpdateCache {
    private UpdateCache() {}
    private static final long CACHE_BUDGET = 150L * 1024 * 1024;
    private static final long CACHE_RETENTION = 7L * 24 * 60 * 60 * 1000;
    private static final long FREE_SPACE_RESERVE = 8L * 1024 * 1024;

    static boolean canEvict(String name, long modified, long now) {
        return name.startsWith("download-") || (name.startsWith("verified-") && name.endsWith(".apk")
            && modified > 0 && modified < now && now - modified > CACHE_RETENTION);
    }

    static void prepare(File directory, long downloadSize, AtomicBoolean destroyed) throws IOException {
        File[] files = directory.listFiles();
        require(files != null, "无法读取更新缓存目录");
        long now = System.currentTimeMillis();
        long used = 0;
        for (File file : files) {
            require(!destroyed.get(), "更新任务已取消");
            // 仅处理私有目录的普通文件，不跟随链接或递归删除子目录。
            require(file.getCanonicalFile().equals(file.getAbsoluteFile()) && file.isFile(),
                "更新缓存目录异常，请在系统应用设置中清除缓存后重试");
            if (canEvict(file.getName(), file.lastModified(), now)) {
                require(file.delete(), "无法清理更新缓存，请在系统应用设置中清除缓存后重试");
            } else {
                long size = file.length();
                require(size <= CACHE_BUDGET - used,
                    "更新缓存超过 150MiB，请在系统应用设置中清除缓存后重试");
                used += size;
            }
        }
        require(downloadSize <= CACHE_BUDGET - used,
            "更新缓存空间不足（上限 150MiB），请在系统应用设置中清除缓存后重试");
        require(directory.getUsableSpace() >= downloadSize + FREE_SPACE_RESERVE,
            "设备剩余空间不足，请在系统应用设置中清除缓存或释放存储空间后重试");
    }
}
