package cn.touful.jiansheng;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "RestAlarm")
public class RestAlarmPlugin extends Plugin {
    private BroadcastReceiver listener;
    @Override public void load() {
        RestAlarm.clearLegacy(getContext()); RestAlarm.restore(getContext());
        listener = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                notifyListeners("restTimerChanged", RestAlarm.snapshot(context));
            }
        };
        ContextCompat.registerReceiver(getContext(), listener, new IntentFilter(RestAlarm.CHANGED), ContextCompat.RECEIVER_NOT_EXPORTED);
    }
    private long owner(PluginCall call) {
        Object raw = call.getData().opt("ownerId");
        return raw instanceof Number ? ((Number) raw).longValue() : 0;
    }
    @PluginMethod public void status(PluginCall call) {
        try {
            RestAlarm.refresh(getContext()); // 活动查询可交付到点提醒，不复用冷启动的静默过期恢复。
            call.resolve(RestAlarm.status(getContext(), owner(call)));
        } catch (RuntimeException error) { call.reject(error.getMessage(), error); }
    }
    @PluginMethod public void attach(PluginCall call) {
        if (owner(call) <= 0) { call.reject("无效的计时所属账号"); return; }
        try { call.resolve(RestAlarm.attach(getContext(), owner(call), call.getObject("legacy"))); }
        catch (RuntimeException error) { call.reject(error.getMessage(), error); }
    }
    @PluginMethod public void completeForeground(PluginCall call) {
        Object raw = call.getData().opt("endTs");
        String token = call.getString("token", "");
        if (!(raw instanceof Number) || owner(call) <= 0 || token.isEmpty() || token.length() > 100) {
            call.reject("无效的休息完成状态"); return;
        }
        try {
            boolean played = RestAlarm.completeForeground(getContext(), owner(call), token, ((Number) raw).longValue());
            JSObject result = RestAlarm.status(getContext(), owner(call));
            result.put("played", played);
            call.resolve(result);
        } catch (RuntimeException error) { call.reject(error.getMessage(), error); }
    }
    @PluginMethod public void update(PluginCall call) {
        try { call.resolve(RestAlarm.update(getContext(), call.getData())); }
        catch (RuntimeException error) { call.reject(error.getMessage(), error); }
    }
    @Override protected void handleOnNewIntent(Intent intent) {
        if (intent.getBooleanExtra("restNotification", false)) notifyListeners("restNotificationTapped", new JSObject());
    }
    @Override protected void handleOnDestroy() {
        if (listener != null) getContext().unregisterReceiver(listener);
    }
}
