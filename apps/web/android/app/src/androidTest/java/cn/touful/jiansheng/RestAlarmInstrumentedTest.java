package cn.touful.jiansheng;

import static org.junit.Assert.*;
import android.app.Notification;
import android.os.Build;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import org.junit.Before;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;

/** 仅独立 .securitytest 包、无 WebView 的 debug 窗口；不连接或修改正式 App 与 API。 */
@RunWith(AndroidJUnit4.class)
public class RestAlarmInstrumentedTest {
    private Context context;
    private ActivityScenario<RestAlarmTestActivity> activity;
    @Before public void prepare() throws Exception {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertTrue("拒绝触及正式 App", context.getPackageName().endsWith(".securitytest"));
        RestAlarm.attach(context, 1, null);
        RestAlarm.update(context, cancel(1));
        await(RestTimerService::isIdle);
        context.getSystemService(NotificationManager.class).cancelAll();
        assertTrue(context.getSharedPreferences("RestAlarm", Context.MODE_PRIVATE).edit().clear().commit());
        activity = ActivityScenario.launch(new Intent(context, RestAlarmTestActivity.class));
    }
    @After public void cleanup() throws Exception {
        RestAlarm.attach(context, 1, null);
        RestAlarm.update(context, cancel(1));
        await(RestTimerService::isIdle);
        if (activity != null) activity.close();
        RestAlarm.setForeground(false);
        shell("dumpsys deviceidle unforce"); shell("dumpsys battery reset");
    }
    private JSObject cancel(long owner) {
        JSObject data = new JSObject(); data.put("id", RestAlarm.REST); data.put("ownerId", owner);
        data.put("token", ""); data.put("endTs", 0L); data.put("clearOwner", true);
        return data;
    }
    private JSObject start(String token, long millis) {
        RestAlarm.attach(context, 1, null);
        JSObject state = RestAlarm.snapshot(context), data = new JSObject();
        data.put("id", RestAlarm.REST); data.put("ownerId", 1); data.put("token", token);
        data.put("endTs", System.currentTimeMillis() + millis); data.put("expectedRevision", state.optLong("revision"));
        data.put("startedAt", System.currentTimeMillis()); data.put("totalSeconds", 60);
        return bridge(data);
    }
    private JSObject bridge(JSObject data) {
        RestAlarmPlugin plugin = new RestAlarmPlugin() { @Override public Context getContext() { return context; } };
        final JSObject[] result = new JSObject[1];
        PluginCall call = new PluginCall(null, "RestAlarm", "test", "update", data) {
            @Override public void resolve(JSObject value) { result[0] = value; }
            @Override public void reject(String message) { fail(message); }
            @Override public void reject(String message, Exception error) { fail(message); }
        };
        plugin.update(call); assertNotNull("原生桥必须完成磁盘保存后返回", result[0]);
        return result[0];
    }
    private interface Condition { boolean getAsBoolean(); }
    private void await(Condition condition) {
        long until = SystemClock.elapsedRealtime() + 15000;
        while (!condition.getAsBoolean() && SystemClock.elapsedRealtime() < until) SystemClock.sleep(50);
        assertTrue("等待原生状态超时", condition.getAsBoolean());
    }
    private Notification notification(int id) {
        for (StatusBarNotification n : context.getSystemService(NotificationManager.class).getActiveNotifications())
            if (n.getId() == id) return n.getNotification();
        return null;
    }
    private Intent delivery(String token, long deadline, long revision, long owner) {
        return new Intent().putExtra("id", RestAlarm.REST).putExtra("token", token).putExtra("deadline", deadline)
            .putExtra("revision", revision).putExtra("ownerId", owner);
    }
    private String shell(String command) throws Exception {
        try (ParcelFileDescriptor fd = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command);
             FileInputStream input = new FileInputStream(fd.getFileDescriptor()); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096]; int count;
            while ((count = input.read(buffer)) >= 0) output.write(buffer, 0, count);
            return output.toString("UTF-8");
        }
    }
    private void home() throws Exception { shell("input keyevent KEYCODE_HOME"); await(() -> !activity.getState().equals(androidx.lifecycle.Lifecycle.State.RESUMED)); }

    @Test public void backgroundEndsBeforeReturningWithoutWebView() throws Exception {
        JSObject result = start("background", 2500);
        assertTrue("已安排系统闹钟", result.optBoolean("scheduled"));
        long deadline = result.optLong("endTs");
        // onCreate 先发布引导通知，onStartCommand 才替换为完整倒计时。
        await(() -> {
            Notification current = notification(RestAlarm.COUNTDOWN);
            return RestAlarm.serviceRunning && current != null && current.actions != null && current.actions.length == 2;
        });
        Notification countdown = notification(RestAlarm.COUNTDOWN);
        assertEquals(deadline, countdown.when);
        assertEquals(Build.VERSION.SDK_INT >= 24, countdown.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER));
        if (Build.VERSION.SDK_INT >= 24) assertTrue(countdown.extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN));
        assertEquals(2, countdown.actions.length);
        home();
        await(() -> "background".equals(RestAlarm.status(context, 1).optString("deliveredToken")));
        assertTrue(RestAlarm.status(context, 1).optLong("lastReceivedAt") >= deadline);
        assertTrue("后台送达应在到点3秒内", RestAlarm.status(context, 1).optLong("lastDelayMs") < 3000);
        await(() -> !RestAlarm.serviceRunning && notification(RestAlarm.COUNTDOWN) == null);
        assertNotNull("结束通知无需返回 App", notification(RestAlarm.REST));
        assertEquals(Notification.CATEGORY_ALARM, notification(RestAlarm.REST).category);
        if (Build.VERSION.SDK_INT >= 26) {
            assertEquals(android.media.AudioAttributes.USAGE_ALARM,
                context.getSystemService(NotificationManager.class).getNotificationChannel(RestAlarm.CHANNEL).getAudioAttributes().getUsage());
        } else {
            assertNotNull(notification(RestAlarm.REST).sound);
            assertNotNull(notification(RestAlarm.REST).vibrate);
        }
    }
    @Test public void notificationPauseResumeSkipAndOldButtonsAreFenced() throws Exception {
        start("controls", 60000); await(() -> {
            Notification current = notification(RestAlarm.COUNTDOWN);
            return current != null && current.actions != null && current.actions.length == 2;
        });
        PendingIntent oldSkip = notification(RestAlarm.COUNTDOWN).actions[1].actionIntent;
        notification(RestAlarm.COUNTDOWN).actions[0].actionIntent.send();
        await(() -> RestAlarm.snapshot(context).optBoolean("paused") && !RestAlarm.serviceRunning);
        long pausedRevision = RestAlarm.snapshot(context).optLong("revision");
        long remaining = RestAlarm.snapshot(context).optLong("pausedRemaining"); assertTrue(remaining > 0);
        await(() -> notification(RestAlarm.PAUSED) != null && "继续".contentEquals(notification(RestAlarm.PAUSED).actions[0].title));
        notification(RestAlarm.PAUSED).actions[0].actionIntent.send();
        await(() -> RestAlarm.snapshot(context).optLong("revision") > pausedRevision && RestAlarm.serviceRunning);
        assertFalse(RestAlarm.snapshot(context).optBoolean("paused"));
        oldSkip.send(); SystemClock.sleep(150);
        assertTrue("旧通知按钮不能跳过已继续的休息", RestAlarm.snapshot(context).optBoolean("running"));
        notification(RestAlarm.COUNTDOWN).actions[1].actionIntent.send();
        await(() -> !RestAlarm.snapshot(context).optBoolean("running") && !RestAlarm.serviceRunning);
        assertEquals("", RestAlarm.snapshot(context).getString("token"));
    }
    @Test public void staleJsCannotUndoNativeSkipAndForegroundCannotDoubleDeliver() throws Exception {
        JSObject old = start("fenced", 60000), state = RestAlarm.snapshot(context);
        Intent skip = new Intent().putExtra("ownerId", 1L).putExtra("token", "fenced")
            .putExtra("revision", state.optLong("revision")).putExtra("control", "skip");
        RestAlarm.control(context, skip);
        JSObject stale = new JSObject(); stale.put("id", RestAlarm.REST); stale.put("ownerId", 1);
        stale.put("token", "fenced"); stale.put("endTs", old.optLong("endTs")); stale.put("expectedRevision", state.optLong("revision"));
        assertFalse(bridge(stale).optBoolean("accepted")); assertFalse(RestAlarm.snapshot(context).optBoolean("running"));
        JSObject once = start("once", 250); SystemClock.sleep(350);
        RestAlarm.deliver(context, delivery("once", once.optLong("endTs"), once.optLong("revision"), 1));
        long deliveredRevision = RestAlarm.snapshot(context).optLong("revision");
        assertFalse(RestAlarm.completeForeground(context, 1, "once", once.optLong("endTs")));
        RestAlarm.deliver(context, delivery("once", once.optLong("endTs"), once.optLong("revision"), 1));
        assertEquals(deliveredRevision, RestAlarm.snapshot(context).optLong("revision"));
    }
    @Test public void oldOwnerCannotControlCancelOrDeliverNewOwner() throws Exception {
        JSObject old = start("owner-one", 60000), oldState = RestAlarm.snapshot(context);
        RestAlarm.attach(context, 2, null);
        JSObject next = new JSObject(); next.put("id", RestAlarm.REST); next.put("ownerId", 2); next.put("token", "owner-two");
        next.put("endTs", System.currentTimeMillis() + 60000); next.put("expectedRevision", RestAlarm.snapshot(context).optLong("revision"));
        bridge(next);
        assertFalse(bridge(cancel(1)).optBoolean("accepted"));
        RestAlarm.control(context, new Intent().putExtra("ownerId", 1L).putExtra("token", "owner-one")
            .putExtra("revision", oldState.optLong("revision")).putExtra("control", "skip"));
        RestAlarm.deliver(context, delivery("owner-one", old.optLong("endTs"), old.optLong("revision"), 1));
        assertEquals("owner-two", RestAlarm.snapshot(context).getString("token"));
        assertTrue(RestAlarm.snapshot(context).optBoolean("running"));
        assertTrue("旧账号状态不可读", RestAlarm.status(context, 1).isNull("timer"));
    }
    @Test public void coldRestoreUsesNativePauseAndDoesNotImportOldMirrorAgain() throws Exception {
        start("restore", 60000);
        JSObject state = RestAlarm.snapshot(context);
        RestAlarm.control(context, new Intent().putExtra("ownerId", 1L).putExtra("token", "restore")
            .putExtra("revision", state.optLong("revision")).putExtra("control", "pause"));
        JSObject staleMirror = new JSObject(); staleMirror.put("token", "restore"); staleMirror.put("paused", false);
        staleMirror.put("endTs", System.currentTimeMillis() + 60000);
        RestAlarm.attach(context, 1, staleMirror);
        assertTrue("旧 TrainingRecovery timer 不能覆盖原生暂停", RestAlarm.snapshot(context).optBoolean("paused"));
        assertEquals(state.optLong("revision") + 1, RestAlarm.snapshot(context).optLong("revision"));
    }
    @Test public void continuousTimersInDozeDeliverBeforeReopen() throws Exception {
        for (int n = 0; n < 3; n++) {
            if (n > 0) { activity.close(); activity = ActivityScenario.launch(new Intent(context, RestAlarmTestActivity.class)); }
            start("doze-" + n, 3000); await(() -> RestAlarm.serviceRunning); home();
            shell("dumpsys battery unplug"); shell("dumpsys deviceidle force-idle");
            final String token = "doze-" + n;
            await(() -> token.equals(RestAlarm.status(context, 1).optString("deliveredToken")));
            assertTrue("连续闹钟不应受 allow-while-idle 限流", RestAlarm.status(context, 1).optLong("lastDelayMs") < 3000);
            shell("dumpsys deviceidle unforce"); shell("dumpsys battery reset");
        }
    }
    @Test public void expiredRestoreDoesNotPlayOrLeaveServiceRunning() throws Exception {
        RestAlarm.attach(context, 1, null);
        context.getSharedPreferences("RestAlarm", Context.MODE_PRIVATE).edit().putString(RestAlarm.REST + ":token", "expired")
            .putBoolean(RestAlarm.REST + ":active", true).putLong(RestAlarm.REST + ":deadline", System.currentTimeMillis() - 10000).commit();
        RestAlarm.restore(context);
        assertTrue(RestAlarm.snapshot(context).optBoolean("finished"));
        assertFalse(RestAlarm.snapshot(context).optBoolean("running"));
        assertEquals(0, RestAlarm.status(context, 1).optLong("lastReceivedAt"));
        await(() -> !RestAlarm.serviceRunning);
    }
    @Test public void firstAttachImportsActiveAndPausedLegacyOnlyOnce() throws Exception {
        JSObject legacy = new JSObject(); legacy.put("token", "legacy-active"); legacy.put("startedAt", System.currentTimeMillis());
        legacy.put("totalSeconds", 60); legacy.put("paused", false); legacy.put("endTs", System.currentTimeMillis() + 60000);
        RestAlarm.attach(context, 1, legacy);
        assertEquals("legacy-active", RestAlarm.snapshot(context).getString("token"));
        assertTrue(RestAlarm.snapshot(context).optBoolean("running"));
        RestAlarm.update(context, cancel(1));
        RestAlarm.attach(context, 1, legacy);
        assertFalse("首次迁移后不能用旧镜像复活已跳过计时", RestAlarm.snapshot(context).optBoolean("running"));

        context.getSharedPreferences("RestAlarm", Context.MODE_PRIVATE).edit().clear().commit();
        legacy.put("token", "legacy-paused"); legacy.put("paused", true); legacy.put("endTs", org.json.JSONObject.NULL);
        legacy.put("pausedRemaining", 12345L);
        RestAlarm.attach(context, 1, legacy);
        assertTrue(RestAlarm.snapshot(context).optBoolean("paused"));
        assertEquals(12345L, RestAlarm.snapshot(context).optLong("pausedRemaining"));
    }
    @Test public void legacyExplicitCancelDoesNotResurrectMirror() {
        context.getSharedPreferences("RestAlarm", Context.MODE_PRIVATE).edit().putString(RestAlarm.REST + ":token", "")
            .putBoolean(RestAlarm.REST + ":active", false).commit();
        JSObject legacy = new JSObject(); legacy.put("token", "old-cancelled"); legacy.put("paused", false);
        legacy.put("endTs", System.currentTimeMillis() + 60000);
        RestAlarm.attach(context, 1, legacy);
        assertFalse(RestAlarm.snapshot(context).optBoolean("running"));
    }
    @Test public void pluginCompletionReturnsNewSnapshot() throws Exception {
        JSObject started = start("plugin-complete", 250); SystemClock.sleep(350);
        RestAlarmPlugin plugin = new RestAlarmPlugin() { @Override public Context getContext() { return context; } };
        JSObject options = new JSObject(); options.put("ownerId", 1); options.put("token", "plugin-complete");
        options.put("endTs", started.optLong("endTs"));
        final JSObject[] result = new JSObject[1];
        plugin.completeForeground(new PluginCall(null, "RestAlarm", "test", "completeForeground", options) {
            @Override public void resolve(JSObject value) { result[0] = value; }
            @Override public void reject(String message) { fail(message); }
            @Override public void reject(String message, Exception error) { fail(message); }
        });
        assertNotNull(result[0]);
        assertTrue(result[0].getJSObject("timer").optBoolean("finished"));
        assertEquals("plugin-complete", result[0].getString("deliveredToken"));
    }
    /** 宿主在方法运行期间截图并实际点击通知按钮，不能用 fixture 安排成功冒充操作验收。 */
    @Test public void hostUiControlsWhileOtherAppIsForeground() throws Exception {
        JSObject result = start("host-ui", 600000);
        assertTrue(result.optBoolean("scheduled"));
        await(() -> RestAlarm.serviceRunning && notification(RestAlarm.COUNTDOWN) != null);
        home();
        boolean sawPaused = false, sawResumed = false;
        long until = SystemClock.elapsedRealtime() + 300000;
        while (SystemClock.elapsedRealtime() < until) {
            JSObject state = RestAlarm.snapshot(context);
            if (state.optBoolean("paused")) sawPaused = true;
            if (sawPaused && state.optBoolean("running") && !state.optBoolean("paused") && RestAlarm.serviceRunning) sawResumed = true;
            if (state.optString("token").isEmpty()) {
                assertTrue("宿主必须实际暂停", sawPaused);
                assertTrue("后台通知继续必须重新启动服务", sawResumed);
                await(RestTimerService::isIdle);
                assertEquals("", RestAlarm.status(context, 1).optString("lastError"));
                return;
            }
            SystemClock.sleep(50);
        }
        fail("宿主通知栏操作未在5分钟内完成");
    }
}
