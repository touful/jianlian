package cn.touful.jiansheng;

import static org.junit.Assert.*;
import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.util.ArrayList;
import java.util.Collections;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** 宿主在两个方法之间覆盖安装：仅独立测试包，不启动 WebView、不访问 API。 */
@RunWith(AndroidJUnit4.class)
public class ReminderUpgradeInstrumentedTest {
    private Context context;
    @Before public void prepare() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertTrue("拒绝触及正式 App", context.getPackageName().endsWith(".securitytest"));
    }
    private SharedPreferences saved() { return context.getSharedPreferences("ReminderUpgradeCheck", Context.MODE_PRIVATE); }
    private String channels() {
        ArrayList<String> values = new ArrayList<>();
        for (NotificationChannel c : context.getSystemService(NotificationManager.class).getNotificationChannels()) {
            values.add(c.getId() + "|" + c.getImportance() + "|" + c.getSound() + "|" + c.shouldVibrate()
                + "|" + c.getLockscreenVisibility() + "|" + c.canShowBadge());
        }
        Collections.sort(values); return values.toString();
    }
    @Test public void captureBeforeUpgrade() throws Exception {
        assertEquals(22, context.getPackageManager().getPackageInfo(context.getPackageName(), 0).getLongVersionCode());
        assertEquals(PackageManager.PERMISSION_GRANTED, context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS));
        assertTrue(context.getSystemService(AlarmManager.class).canScheduleExactAlarms());
        assertTrue(context.getPackageManager().canRequestPackageInstalls());
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        assertNull("使用刚安装的独立旧包", manager.getNotificationChannel(RestAlarm.CHANNEL));
        NotificationChannel reminder = new NotificationChannel(RestAlarm.CHANNEL, "组间休息提醒", NotificationManager.IMPORTANCE_LOW);
        reminder.setSound(null, null); reminder.enableVibration(false); reminder.setShowBadge(false);
        reminder.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE); manager.createNotificationChannel(reminder);
        RestAlarm.channel(context);
        RestAlarm.attach(context, 1, null);
        JSObject paused = new JSObject();
        paused.put("id", RestAlarm.REST); paused.put("ownerId", 1); paused.put("token", "upgrade-paused");
        paused.put("endTs", 0L); paused.put("paused", true); paused.put("pausedRemaining", 35000L);
        paused.put("startedAt", System.currentTimeMillis()); paused.put("totalSeconds", 60);
        paused.put("expectedRevision", RestAlarm.snapshot(context).optLong("revision"));
        assertTrue(RestAlarm.update(context, paused).optBoolean("accepted"));
        assertTrue(saved().edit().putString("channels", channels()).putString("timer", RestAlarm.snapshot(context).toString())
            .putInt("alarmVolume", context.getSystemService(AudioManager.class).getStreamVolume(AudioManager.STREAM_ALARM)).commit());
    }
    @Test public void verifyAfterUpgrade() throws Exception {
        assertEquals(23, context.getPackageManager().getPackageInfo(context.getPackageName(), 0).getLongVersionCode());
        assertTrue("升级前证据必须存在", saved().contains("channels"));
        assertEquals(PackageManager.PERMISSION_GRANTED, context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS));
        assertTrue(context.getSystemService(AlarmManager.class).canScheduleExactAlarms());
        assertTrue(context.getPackageManager().canRequestPackageInstalls());
        JSObject status = RestAlarm.status(context, 1);
        assertTrue(status.optBoolean("notificationsAllowed")); assertTrue(status.optBoolean("channelEnabled"));
        assertTrue(status.optBoolean("exact")); assertFalse(status.optBoolean("soundEnabled"));
        assertFalse(status.optBoolean("headsUp")); assertFalse(status.optBoolean("audible"));
        assertEquals(saved().getInt("alarmVolume", -1), status.optInt("alarmVolume"));
        assertEquals("渠道设置和数量保留", saved().getString("channels", ""), channels());
        assertEquals("暂停休息和版本保留", saved().getString("timer", ""), RestAlarm.snapshot(context).toString());
        assertTrue(RestAlarm.snapshot(context).optBoolean("paused"));
        ReminderSettingsPlugin plugin = new ReminderSettingsPlugin() { @Override public Context getContext() { return context; } };
        final JSObject[] result = new JSObject[1];
        plugin.requestNotifications(new PluginCall(null, "ReminderSettings", "test", "requestNotifications", new JSObject()) {
            @Override public void resolve(JSObject value) { result[0] = value; }
            @Override public void reject(String message) { fail(message); }
        });
        assertNotNull("已授权不需要 Activity 或设置弹窗", result[0]);
        assertEquals("granted", result[0].optString("status"));
    }
}
