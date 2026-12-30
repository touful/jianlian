package cn.touful.jiansheng;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import static cn.touful.jiansheng.UpdateManifest.require;

/** 只做有界 ZIP 预检；包身份及签名由 Android 插件在预检成功后继续核验。 */
final class ApkArchive {
    private ApkArchive() {}
    interface Deadline { void check() throws IOException; }
    static final long EXPANDED_LIMIT = 256L * 1024 * 1024;
    private static final long METADATA_LIMIT = 2L * 1024 * 1024;
    // 平台 v1 解析可能同时保留所有 META-INF 字节，另限累计量以避免堆内存放大。
    private static final long METADATA_TOTAL_LIMIT = 16L * 1024 * 1024;
    static final int ENTRY_LIMIT = 100_000;

    static void preflight(File apk, Deadline deadline) throws IOException {
        long expanded = 0;
        long metadataBytes = 0;
        boolean manifestFound = false;
        Set<String> names = new HashSet<>();
        // ZipFile 本身不启用 Jar 签名验证（等价于 verify=false 的预检阶段），
        // 不使用 JarFile(true)，避免其在限额检查前隐式加载 META-INF。
        try (ZipFile zip = new ZipFile(apk, ZipFile.OPEN_READ)) {
            Enumeration<? extends ZipEntry> entries = zip.entries();
            byte[] buffer = new byte[32 * 1024];
            while (entries.hasMoreElements()) {
                deadline.check();
                ZipEntry entry = entries.nextElement();
                String name = entry.getName();
                require(names.add(name), "安装包包含重复文件条目");
                require(names.size() <= ENTRY_LIMIT, "安装包文件条目过多");
                boolean manifest = "AndroidManifest.xml".equals(name);
                if (manifest) {
                    require(!entry.isDirectory(), "安装包 AndroidManifest.xml 不是文件");
                    manifestFound = true;
                }
                // 对所有 META-INF 条目采用同一上限，覆盖大小写变体及全部签名元数据。
                boolean metadata = name.toUpperCase(Locale.ROOT).startsWith("META-INF/");
                long limit = manifest || metadata ? METADATA_LIMIT : EXPANDED_LIMIT;
                require(entry.getSize() <= limit, "安装包单项展开大小超过安全限制");
                long entryBytes = 0;
                // 连目录条目也读取，不信任声明的展开大小，不跳过 META-INF。
                try (InputStream input = zip.getInputStream(entry)) {
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        deadline.check();
                        entryBytes += count;
                        expanded += count;
                        if (metadata) {
                            metadataBytes += count;
                            require(metadataBytes <= METADATA_TOTAL_LIMIT, "安装包签名元数据累计大小超过安全限制");
                        }
                        require(entryBytes <= limit, "安装包单项展开大小超过安全限制");
                        require(expanded <= EXPANDED_LIMIT, "安装包解压内容超过安全限制");
                    }
                }
                deadline.check();
                require(entry.getSize() < 0 || entryBytes == entry.getSize(), "安装包文件条目长度不一致");
            }
        }
        deadline.check();
        require(manifestFound, "安装包缺少 AndroidManifest.xml");
    }
}
