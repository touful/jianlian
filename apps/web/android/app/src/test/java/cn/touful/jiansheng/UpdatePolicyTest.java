package cn.touful.jiansheng;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import static org.junit.Assert.*;

public class UpdatePolicyTest {
    @Rule public TemporaryFolder folder = new TemporaryFolder();

    private Map<String, String> valid() {
        Map<String, String> values = new HashMap<>();
        values.put("versionName", "1.2.3-beta.1+build");
        values.put("versionCode", "123");
        values.put("fileName", "jiansheng-v1.2.3-vc123.apk");
        values.put("sha256", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
        values.put("size", "52428800");
        values.put("notes", "说明");
        return values;
    }

    @Test public void fieldLimitsAndTypes() throws IOException {
        assertEquals(UpdateManifest.APK_LIMIT, new UpdateManifest(valid()).size);
        for (String[] invalid : new String[][] { {"size", "52428801"}, {"size", "0"}, {"size", "1e5"},
            {"versionCode", "2147483648"}, {"versionCode", "01"}, {"versionName", "1.0.0-01"},
            {"fileName", "../test.apk"}, {"sha256", ""}, {"extra", "unknown"} }) {
            Map<String, String> values = valid();
            values.put(invalid[0], invalid[1]);
            assertThrows(IOException.class, () -> new UpdateManifest(values));
        }
    }

    @Test public void strictLexicalChecks() throws IOException {
        UpdateManifest.validateJsonLexemes("{\"notes\":\"中文\\n\\u4E00\"}");
        for (String input : new String[]{"\ufeff{}", "{;}", "\"\\q\"", "\"\\u00XX\"", "\"line\nbreak\"", "\"unfinished"}) {
            assertThrows(IOException.class, () -> UpdateManifest.validateJsonLexemes(input));
        }
    }

    @Test public void onlyStaleDownloadsOrExpiredVerifiedPackagesAreEvicted() {
        long week = 7L * 86400000L;
        assertTrue(UpdateCache.canEvict("download-1", 1, 2));
        assertFalse(UpdateCache.canEvict("verified-a.apk", 1, week + 1));
        assertTrue(UpdateCache.canEvict("verified-a.apk", 1, week + 2));
        assertFalse(UpdateCache.canEvict("other.apk", 1, week + 2));
        assertFalse(UpdateCache.canEvict("verified-a.apk", 0, week + 2));
    }

    private File archive(String... names) throws IOException {
        return archive(1, names);
    }

    private File archive(int bytes, String... names) throws IOException {
        File file = folder.newFile();
        byte[] buffer = new byte[32 * 1024];
        try (ZipOutputStream zip = new ZipOutputStream(new FileOutputStream(file))) {
            zip.setLevel(1);
            for (String name : names) {
                zip.putNextEntry(new ZipEntry(name));
                int size = name.equals("AndroidManifest.xml") ? 1 : bytes;
                for (int remaining = size; remaining > 0; remaining -= buffer.length) {
                    zip.write(buffer, 0, Math.min(buffer.length, remaining));
                }
                zip.closeEntry();
            }
        }
        return file;
    }

    @Test public void enforcesIndividualAndAggregateMetadataLimits() throws IOException {
        int limit = 2 * 1024 * 1024;
        File single = archive(limit + 1, "AndroidManifest.xml", "meta-inf/test");
        IOException tooLarge = assertThrows(IOException.class, () -> ApkArchive.preflight(single, () -> {}));
        assertTrue(tooLarge.getMessage().contains("单项"));
        String[] names = new String[10];
        names[0] = "AndroidManifest.xml";
        for (int i = 1; i < names.length; i++) names[i] = "META-INF/" + i;
        ApkArchive.preflight(archive(limit, java.util.Arrays.copyOf(names, 9)), () -> {});
        File total = archive(limit, names);
        IOException combined = assertThrows(IOException.class, () -> ApkArchive.preflight(total, () -> {}));
        assertTrue(combined.getMessage().contains("元数据累计"));
    }

    @Test public void abortsDuringReadAndBoundsTotalExpansion() throws IOException {
        File apk = archive(128 * 1024 * 1024, "AndroidManifest.xml", "a", "b");
        int[] checks = { 0 };
        IOException cancelled = assertThrows(IOException.class, () -> ApkArchive.preflight(apk, () -> {
            if (++checks[0] == 12) throw new IOException("interrupted");
        }));
        assertEquals("interrupted", cancelled.getMessage());
        IOException combined = assertThrows(IOException.class, () -> ApkArchive.preflight(apk, () -> {}));
        assertTrue(combined.getMessage().contains("解压内容"));
    }

    @Test public void archiveRequiresManifestAndHonoursCancellation() throws IOException {
        File apk = archive("AndroidManifest.xml", "classes.dex");
        ApkArchive.preflight(apk, () -> {});
        File missing = archive("classes.dex");
        assertThrows(IOException.class, () -> ApkArchive.preflight(missing, () -> {}));
        IOException cancelled = assertThrows(IOException.class, () -> ApkArchive.preflight(apk, () -> { throw new IOException("cancelled"); }));
        assertEquals("cancelled", cancelled.getMessage());
    }
}
