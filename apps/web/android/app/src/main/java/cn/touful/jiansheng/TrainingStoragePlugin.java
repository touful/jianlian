package cn.touful.jiansheng;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 提交凭据必须完成磁盘写入后才回调 JS；不能用异步 apply 充当持久化成功。 */
@CapacitorPlugin(name = "TrainingStorage")
public class TrainingStoragePlugin extends Plugin {
    // 插件/JS视图重建不能丢掉同进程内的不确定写标记；两种训练键共用一个文件。
    private static final TrainingStorageGuard guard = new TrainingStorageGuard();
    static void store(SharedPreferences prefs, String key, String value) {
        guard.write(() -> prefs.edit().putString(key, value)
            .putString("_durable_retry", java.util.UUID.randomUUID().toString()).commit());
    }
    static String restore(SharedPreferences prefs, String key) {
        return guard.read(() -> prefs.getString(key, null), () -> prefs.edit()
            .putString("_durable_retry", java.util.UUID.randomUUID().toString()).commit());
    }
    private boolean valid(String key) {
        return key != null && key.matches("js_training_(state_v2|offline_v1):[1-9][0-9]*");
    }

    @PluginMethod
    public void get(PluginCall call) {
        String key = call.getString("key");
        if (!valid(key)) { call.reject("Invalid training storage key"); return; }
        getBridge().execute(() -> {
            try {
                SharedPreferences prefs = getContext().getSharedPreferences("TrainingRecovery", Context.MODE_PRIVATE);
                // 真实变更标记强制旧Android也重写整个文件，避免空editor因“无变化”假成功。
                String value = restore(prefs, key);
                JSObject result = new JSObject(); result.put("value", value); call.resolve(result);
            } catch (Exception error) { call.reject("Training storage recovery failed", error); }
        });
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (!valid(key) || value == null) { call.reject("Invalid training storage value"); return; }
        getBridge().execute(() -> {
            try {
                store(getContext().getSharedPreferences("TrainingRecovery", Context.MODE_PRIVATE), key, value);
                call.resolve();
            } catch (Exception error) { call.reject("Training storage write failed", error); }
        });
    }
}
