package com.getcapacitor.myapp;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Xml;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.aparajita.capacitor.securestorage.SecureStorage;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.File;
import java.io.FileInputStream;
import java.lang.reflect.Proxy;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.xmlpull.v1.XmlPullParser;

/** 只接触独立 securitytest 包中的随机测试键；使用真实 Android Keystore 和 PluginCall 参数解析。 */
@RunWith(AndroidJUnit4.class)
public class SecureStorageDurabilityTest {
    private static final String PREFS = "WSSecureStorageSharedPreferences";
    private Context context;
    private String key;

    @Before public void isolate() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("禁止对正常应用运行写入测试", "cn.touful.jiansheng.securitytest", context.getPackageName());
        key = "capacitor-storage_durability_" + UUID.randomUUID();
    }

    // 只替换回调终点；输入读取、插件方法、加解密和错误映射均运行真实实现。
    private static class Call extends PluginCall {
        int resolves;
        int rejects;
        String code;
        JSObject result;
        Runnable atResolve = () -> {};
        Call(String method, JSObject data) { super(null, "SecureStorage", "test", method, data); }
        @Override public void resolve() { atResolve.run(); resolves++; }
        @Override public void resolve(JSObject data) { result = data; resolve(); }
        @Override public void reject(String message, String code, Exception ex, JSObject data) {
            this.code = code;
            rejects++;
        }
    }

    private SecureStorage plugin(Context suppliedContext) {
        return new SecureStorage() {
            @Override public Context getContext() { return suppliedContext; }
        };
    }

    private Call call(String method) { return new Call(method, new JSObject().put("prefixedKey", key)); }
    private void success(Call call) { assertEquals(1, call.resolves); assertEquals(0, call.rejects); }
    private void failure(Call call) {
        assertEquals("不得提前 resolve", 0, call.resolves);
        assertEquals(1, call.rejects);
        assertEquals("osError", call.code);
    }

    private String diskValue() throws Exception { return diskValue(key); }

    private String diskValue(String prefixedKey) throws Exception {
        File file = new File(context.getApplicationInfo().dataDir, "shared_prefs/" + PREFS + ".xml");
        if (!file.exists()) return null;
        try (FileInputStream stream = new FileInputStream(file)) {
            XmlPullParser parser = Xml.newPullParser();
            parser.setInput(stream, "UTF-8");
            for (int event = parser.getEventType(); event != XmlPullParser.END_DOCUMENT; event = parser.next()) {
                if (event == XmlPullParser.START_TAG && "string".equals(parser.getName())
                    && prefixedKey.equals(parser.getAttributeValue(null, "name"))) return parser.nextText();
            }
        }
        return null;
    }

    @Test public void setResolvesOnlyAfterCommitAndRoundTrips() throws Exception {
        String value = "{\"token\":\"fixture-only-凭据\"}";
        Call set = call("internalSetItem");
        set.getData().put("data", value);
        set.atResolve = () -> {
            try {
                String persisted = diskValue();
                assertNotNull("resolve 时必须已有磁盘密文", persisted);
                assertFalse(persisted.contains("fixture-only"));
                assertEquals(2, persisted.split("\u0010").length);
            } catch (Exception e) { throw new AssertionError(e); }
        };
        plugin(context).internalSetItem(set);
        success(set);
        Call get = call("internalGetItem");
        plugin(context).internalGetItem(get);
        success(get);
        assertEquals(value, get.result.getString("data"));
    }

    @Test public void readsV8CiphertextWithoutMigration() throws Exception {
        // 8.0.0 npm Java 格式：prefixedKey 为 alias，UTF-8，AES/GCM，密文+tag 与 IV 分别 base64 后以 U+0010 连接。
        KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(key, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey());
        String plaintext = "{\"legacy\":\"8.0.0-兼容\"}";
        int flags = Base64.NO_PADDING | Base64.NO_WRAP;
        String encoded = Base64.encodeToString(cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8)), flags)
            + '\u0010' + Base64.encodeToString(cipher.getIV(), flags);
        assertTrue(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(key, encoded).commit());
        Call get = call("internalGetItem");
        plugin(context).internalGetItem(get);
        success(get);
        assertEquals(plaintext, get.result.getString("data"));
        assertEquals("读取不得重写旧格式", encoded, diskValue());
    }

    private final class FailedCommitContext extends ContextWrapper {
        int commits;
        boolean failCommits = true;
        FailedCommitContext() { super(context); }
        @Override public SharedPreferences getSharedPreferences(String name, int mode) {
            SharedPreferences real = super.getSharedPreferences(name, mode);
            return (SharedPreferences) Proxy.newProxyInstance(SharedPreferences.class.getClassLoader(),
                new Class<?>[] { SharedPreferences.class }, (proxy, method, args) -> {
                    if (!method.getName().equals("edit")) return method.invoke(real, args);
                    SharedPreferences.Editor editor = real.edit();
                    return Proxy.newProxyInstance(SharedPreferences.Editor.class.getClassLoader(),
                        new Class<?>[] { SharedPreferences.Editor.class }, (editorProxy, editMethod, editArgs) -> {
                            if (editMethod.getName().equals("commit")) {
                                commits++;
                                if (failCommits) return false;
                            }
                            if (editMethod.getName().equals("apply")) throw new AssertionError("禁止异步 apply");
                            Object result = editMethod.invoke(editor, editArgs);
                            return result == editor ? editorProxy : result;
                        });
                });
        }
    }

    private void seed() { seed(key); }

    private void seed(String prefixedKey) {
        Call set = new Call("internalSetItem", new JSObject().put("prefixedKey", prefixedKey));
        set.getData().put("data", "test-only");
        plugin(context).internalSetItem(set);
        success(set);
    }

    @Test public void failedSetCommitRejectsInsteadOfResolving() {
        FailedCommitContext failing = new FailedCommitContext();
        Call set = call("internalSetItem");
        set.getData().put("data", "not-persisted");
        plugin(failing).internalSetItem(set);
        assertEquals(1, failing.commits);
        failure(set);
    }

    @Test public void removeCommitsBeforeResolve() throws Exception {
        seed();
        Call remove = call("internalRemoveItem");
        remove.atResolve = () -> {
            try { assertNull(diskValue()); } catch (Exception e) { throw new AssertionError(e); }
        };
        plugin(context).internalRemoveItem(remove);
        success(remove);
        assertTrue(remove.result.getBool("success"));
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        assertFalse(store.containsAlias(key));
    }

    @Test public void failedRemoveCommitRejectsInsteadOfResolving() {
        seed();
        FailedCommitContext failing = new FailedCommitContext();
        Call remove = call("internalRemoveItem");
        plugin(failing).internalRemoveItem(remove);
        assertEquals(1, failing.commits);
        failure(remove);
    }

    private KeyStore store() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private Call clear(String prefix) {
        // 不改变上游 _prefix 参数；所有测试仅选择本次随机生成的前缀。
        return new Call("clearItemsWithPrefix", new JSObject().put("_prefix", prefix));
    }

    @Test public void failedRemoveRetriesOrphanPrefsAfterRecovery() throws Exception {
        seed();
        String persisted = diskValue();
        assertNotNull(persisted);
        FailedCommitContext failing = new FailedCommitContext();
        SecureStorage plugin = plugin(failing);
        Call first = call("internalRemoveItem");
        plugin.internalRemoveItem(first);
        failure(first);
        assertEquals(1, failing.commits);
        assertFalse(store().containsAlias(key));
        assertEquals("失败后磁盘密文仍在", persisted, diskValue());

        Call stillFailing = call("internalRemoveItem");
        plugin.internalRemoveItem(stillFailing);
        failure(stillFailing);
        assertEquals("无 alias 也必须 commit", 2, failing.commits);
        assertEquals(persisted, diskValue());

        failing.failCommits = false;
        Call retry = call("internalRemoveItem");
        retry.atResolve = () -> {
            try { assertNull("重试 resolve 前必须清除磁盘密文", diskValue()); }
            catch (Exception e) { throw new AssertionError(e); }
        };
        plugin.internalRemoveItem(retry);
        success(retry);
        assertTrue("残留 prefs 也算真实存在", retry.result.getBool("success"));
        assertEquals(3, failing.commits);
        assertFalse(store().containsAlias(key));
        Call absent = call("internalRemoveItem");
        plugin.internalRemoveItem(absent);
        success(absent);
        assertFalse(absent.result.getBool("success"));
        assertEquals(4, failing.commits);
    }

    @Test public void missingRemoveStillChecksCommitAndReturnsFalse() throws Exception {
        assertFalse(store().containsAlias(key));
        assertNull(diskValue());
        FailedCommitContext failing = new FailedCommitContext();
        Call first = call("internalRemoveItem");
        plugin(failing).internalRemoveItem(first);
        failure(first);
        assertEquals(1, failing.commits);
        failing.failCommits = false;
        Call retry = call("internalRemoveItem");
        plugin(failing).internalRemoveItem(retry);
        success(retry);
        assertFalse(retry.result.getBool("success"));
        assertEquals(2, failing.commits);
        assertNull(diskValue());
    }

    @Test public void aliasOnlyRemoveReturnsTrue() throws Exception {
        seed();
        assertTrue(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(key).commit());
        assertNull(diskValue());
        assertTrue(store().containsAlias(key));
        Call remove = call("internalRemoveItem");
        plugin(context).internalRemoveItem(remove);
        success(remove);
        assertTrue(remove.result.getBool("success"));
        assertFalse(store().containsAlias(key));
    }

    @Test public void failedClearRetriesOrphanPrefsAfterRecovery() throws Exception {
        seed();
        String persisted = diskValue();
        assertNotNull(persisted);
        FailedCommitContext failing = new FailedCommitContext();
        SecureStorage plugin = plugin(failing);
        Call first = clear(key);
        plugin.clearItemsWithPrefix(first);
        failure(first);
        assertEquals(1, failing.commits);
        assertFalse(store().containsAlias(key));
        assertEquals(persisted, diskValue());

        Call stillFailing = clear(key);
        plugin.clearItemsWithPrefix(stillFailing);
        failure(stillFailing);
        assertEquals("孤儿 prefs 仍需 commit 并报告失败", 2, failing.commits);
        assertEquals(persisted, diskValue());

        failing.failCommits = false;
        Call retry = clear(key);
        retry.atResolve = () -> {
            try { assertNull("clear 重试 resolve 前必须清除磁盘密文", diskValue()); }
            catch (Exception e) { throw new AssertionError(e); }
        };
        plugin.clearItemsWithPrefix(retry);
        success(retry);
        assertEquals(3, failing.commits);
        assertFalse(store().containsAlias(key));
        Call empty = clear(key);
        plugin.clearItemsWithPrefix(empty);
        success(empty);
        assertEquals("空前缀结果集不应删除其他记录", 3, failing.commits);
    }

    @Test public void clearIncludesOrphansButPreservesOtherPrefixes() throws Exception {
        String prefix = key + "_selected_";
        String orphan = prefix + "orphan";
        String live = prefix + "live";
        String sibling = key + "_selectedElsewhere";
        String unrelated = "outside_" + prefix;
        seed(orphan);
        seed(live);
        seed(sibling);
        seed(unrelated);
        store().deleteEntry(orphan);
        store().deleteEntry(unrelated);
        String siblingValue = diskValue(sibling);
        String unrelatedValue = diskValue(unrelated);
        assertNotNull(diskValue(orphan));
        assertNotNull(siblingValue);
        assertNotNull(unrelatedValue);
        FailedCommitContext recording = new FailedCommitContext();
        recording.failCommits = false;
        Call clear = clear(prefix);
        plugin(recording).clearItemsWithPrefix(clear);
        success(clear);
        assertEquals("alias/prefs 重叠的记录只处理一次", 2, recording.commits);
        assertNull(diskValue(orphan));
        assertNull(diskValue(live));
        assertFalse(store().containsAlias(orphan));
        assertFalse(store().containsAlias(live));
        assertTrue(store().containsAlias(sibling));
        assertEquals("不能扩大为父前缀", siblingValue, diskValue(sibling));
        assertEquals("不能清除不匹配的孤儿记录", unrelatedValue, diskValue(unrelated));
    }

    @Test public void failedClearCommitRejectsInsteadOfResolving() {
        seed();
        FailedCommitContext failing = new FailedCommitContext();
        // 上游 Android 使用 _prefix，限制为本测试唯一键，绝不清空整个存储。
        Call clear = new Call("clearItemsWithPrefix", new JSObject().put("_prefix", key));
        plugin(failing).clearItemsWithPrefix(clear);
        assertEquals(1, failing.commits);
        failure(clear);
    }
}
