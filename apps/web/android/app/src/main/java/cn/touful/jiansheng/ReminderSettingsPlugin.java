package cn.touful.jiansheng;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** 首次通知申请复用 Capacitor；设置页只跳转，返回前台后读取实际状态。 */
@CapacitorPlugin(name = "ReminderSettings", permissions = {
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
})
public class ReminderSettingsPlugin extends Plugin {
    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            call.resolve(new JSObject().put("status", "granted"));
            return;
        }
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            && getPermissionState("notifications") != PermissionState.DENIED) {
            if (getActivity() == null) { call.reject("当前页面已关闭，请返回后重试"); return; }
            getActivity().runOnUiThread(() -> requestPermissionForAlias("notifications", call, "notificationsResult"));
        } else {
            // 已拒绝或由系统设置关闭：只在用户点击后打开已有设置入口。
            openSettings(call, "notifications", new JSObject().put("status", "settings-opened"));
        }
    }

    @PermissionCallback
    private void notificationsResult(PluginCall call) {
        call.resolve(new JSObject().put("status",
            NotificationManagerCompat.from(getContext()).areNotificationsEnabled() ? "granted" : "denied"));
    }

    @PluginMethod
    public void open(PluginCall call) {
        String target = call.getString("target", "notifications");
        if (!target.equals("notifications") && !target.equals("exact") && !target.equals("channel")) {
            call.reject("无效的提醒设置入口");
            return;
        }
        openSettings(call, target, new JSObject());
    }

    private void openSettings(PluginCall call, String target, JSObject result) {
        if (getActivity() == null) { call.reject("当前页面已关闭，请返回后重试"); return; }
        getActivity().runOnUiThread(() -> {
            String packageName = getContext().getPackageName();
            Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + packageName));
            Intent intent = fallback;
            if (target.equals("exact") && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + packageName));
            } else if (target.equals("channel") && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                RestAlarm.channel(getContext());
                intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                    .putExtra(Settings.EXTRA_CHANNEL_ID, RestAlarm.CHANNEL);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName);
            }
            try {
                try { getActivity().startActivity(intent); }
                catch (Exception unavailable) { getActivity().startActivity(fallback); }
                call.resolve(result);
            } catch (Exception error) {
                call.reject("无法打开系统设置，请从手机设置进入简练的通知权限", error);
            }
        });
    }
}
