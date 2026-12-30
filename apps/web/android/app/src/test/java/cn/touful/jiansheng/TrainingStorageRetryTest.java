package cn.touful.jiansheng;

import android.content.SharedPreferences;
import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.Map;
import org.junit.Test;
import static org.junit.Assert.*;

public class TrainingStorageRetryTest {
    @Test public void failedSetThenSameValueDirectRetryReallyWritesFile() {
        Map<String, String> memory = new HashMap<>(), disk = new HashMap<>();
        String key = "js_training_offline_v1:1";
        memory.put(key, "old"); disk.putAll(memory);
        boolean[] fail = { true }; int[] diskAttempts = { 0 };
        SharedPreferences prefs = (SharedPreferences) Proxy.newProxyInstance(SharedPreferences.class.getClassLoader(),
            new Class<?>[] { SharedPreferences.class }, (p, method, args) -> {
                if (method.getName().equals("getString")) return memory.containsKey(args[0]) ? memory.get(args[0]) : args[1];
                if (!method.getName().equals("edit")) throw new AssertionError(method.getName());
                Map<String, String> pending = new HashMap<>();
                return Proxy.newProxyInstance(SharedPreferences.Editor.class.getClassLoader(), new Class<?>[] { SharedPreferences.Editor.class }, (editor, edit, values) -> {
                    if (edit.getName().equals("putString")) { pending.put((String) values[0], (String) values[1]); return editor; }
                    if (!edit.getName().equals("commit")) throw new AssertionError(edit.getName());
                    boolean changed = false;
                    for (Map.Entry<String, String> entry : pending.entrySet()) {
                        if (!entry.getValue().equals(memory.get(entry.getKey()))) changed = true;
                    }
                    memory.putAll(pending);
                    // API23旧文件存在且editor无变化时可返回true而不重试磁盘。
                    if (!changed) return true;
                    diskAttempts[0]++;
                    if (fail[0]) return false;
                    disk.clear(); disk.putAll(memory); return true;
                });
            });
        try { TrainingStoragePlugin.store(prefs, key, "pending"); fail(); }
        catch (IllegalStateException expected) { }
        assertEquals("old", disk.get(key));
        String marker = memory.get("_durable_retry");
        try { TrainingStoragePlugin.store(prefs, key, "pending"); fail(); }
        catch (IllegalStateException expected) { }
        assertNotEquals(marker, memory.get("_durable_retry"));
        fail[0] = false;
        TrainingStoragePlugin.store(prefs, key, "pending");
        assertEquals(3, diskAttempts[0]); assertEquals("pending", disk.get(key));
        assertEquals("pending", TrainingStoragePlugin.restore(prefs, key)); assertEquals(3, diskAttempts[0]);
    }
}
