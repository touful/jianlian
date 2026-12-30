package cn.touful.jiansheng;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import org.json.JSONObject;

/** APK 休息状态的唯一持久来源；通知操作和到点提醒均不需要 WebView 或网络。 */
final class RestAlarm {
    static final int REST = 9101, TEST = 9102, COUNTDOWN = 9103, PAUSED = 9104;
    // 渠道 ID 关联用户的系统设置，普通版本更新不更名、不删除重建。
    static final String CHANNEL = "training_rest_alarm_v3", COUNTDOWN_CHANNEL = "training_rest_countdown";
    static final String CHANGED = "cn.touful.jiansheng.REST_CHANGED";
    static final String CONTROL = "cn.touful.jiansheng.REST_CONTROL";
    private static boolean foreground;
    private static long foregroundSince;
    static volatile boolean serviceRunning;
    private static final TrainingStorageGuard storage = new TrainingStorageGuard();

    static synchronized void setForeground(boolean active) {
        if (active && !foreground) foregroundSince = System.currentTimeMillis();
        foreground = active;
    }
    private static boolean currentForeground(long deadline) {
        return foreground && foregroundSince <= deadline && System.currentTimeMillis() - deadline <= 5000;
    }
    private static SharedPreferences prefs(Context context) {
        SharedPreferences value = context.getSharedPreferences("RestAlarm", Context.MODE_PRIVATE);
        storage.ensure(() -> value.edit().putString("_durable_retry", java.util.UUID.randomUUID().toString()).commit());
        return value;
    }
    private static long number(JSObject data, String key, long fallback) {
        Object raw = data.opt(key);
        return raw instanceof Number ? ((Number) raw).longValue() : fallback;
    }
    private static Uri sound(Context context) {
        return Uri.parse("android.resource://" + context.getPackageName() + "/raw/rest_end");
    }
    static void channel(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager.getNotificationChannel(CHANNEL) == null) {
            // 声音用途不能原地修改；一次创建新渠道并保留旧渠道的禁用、静音、自定义铃声与震动选择。
            NotificationChannel old = manager.getNotificationChannel("training_rest_v2");
            NotificationChannel next = new NotificationChannel(CHANNEL, "组间休息提醒",
                old == null ? NotificationManager.IMPORTANCE_HIGH : old.getImportance());
            next.setDescription("休息结束时按闹钟音量发声、震动并显示横幅");
            next.setSound(old == null ? sound(context) : old.getSound(),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
            next.enableVibration(old == null || old.shouldVibrate());
            if (old != null && old.getVibrationPattern() != null) next.setVibrationPattern(old.getVibrationPattern());
            next.setLockscreenVisibility(old == null ? Notification.VISIBILITY_PUBLIC : old.getLockscreenVisibility());
            manager.createNotificationChannel(next);
        }
        if (manager.getNotificationChannel(COUNTDOWN_CHANNEL) == null) {
            NotificationChannel ongoing = new NotificationChannel(COUNTDOWN_CHANNEL, "休息倒计时", NotificationManager.IMPORTANCE_LOW);
            ongoing.setSound(null, null); ongoing.enableVibration(false); ongoing.setShowBadge(false);
            manager.createNotificationChannel(ongoing);
        }
    }
    static synchronized JSObject snapshot(Context context) {
        SharedPreferences p = prefs(context);
        String token = p.getString(REST + ":token", "");
        boolean finished = p.getBoolean(REST + ":finished", false), paused = p.getBoolean(REST + ":paused", false);
        boolean running = !token.isEmpty() && !finished;
        JSObject result = new JSObject();
        result.put("ownerId", p.getLong("ownerId", 0)); result.put("token", token);
        result.put("revision", p.getLong(REST + ":revision", 0));
        result.put("startedAt", p.getLong(REST + ":startedAt", 0));
        result.put("totalSeconds", p.getInt(REST + ":totalSeconds", 90));
        result.put("running", running); result.put("paused", running && paused); result.put("finished", finished);
        result.put("endTs", running && !paused ? p.getLong(REST + ":deadline", 0) : JSONObject.NULL);
        result.put("pausedRemaining", running && paused ? p.getLong(REST + ":remaining", 0) : JSONObject.NULL);
        return result;
    }
    static synchronized JSObject status(Context context, long ownerId) {
        channel(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        boolean notificationsAllowed = NotificationManagerCompat.from(context).areNotificationsEnabled();
        boolean channelEnabled = true, soundEnabled = true, headsUp = true;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = manager.getNotificationChannel(CHANNEL);
            channelEnabled = c != null && c.getImportance() != NotificationManager.IMPORTANCE_NONE;
            soundEnabled = c != null && c.getSound() != null;
            headsUp = c != null && c.getImportance() >= NotificationManager.IMPORTANCE_HIGH;
        }
        int alarmVolume = context.getSystemService(AudioManager.class).getStreamVolume(AudioManager.STREAM_ALARM);
        boolean exact = Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();
        SharedPreferences p = prefs(context);
        boolean owned = ownerId > 0 && p.getLong("ownerId", 0) == ownerId;
        JSObject result = new JSObject();
        result.put("enabled", notificationsAllowed && channelEnabled); result.put("exact", exact);
        result.put("audible", soundEnabled && alarmVolume > 0); result.put("headsUp", headsUp);
        result.put("notificationsAllowed", notificationsAllowed); result.put("channelEnabled", channelEnabled);
        result.put("soundEnabled", soundEnabled); result.put("alarmVolume", alarmVolume);
        result.put("timer", owned ? snapshot(context) : JSONObject.NULL);
        result.put("deliveredToken", owned ? p.getString("deliveredToken", "") : "");
        result.put("serviceRunning", owned && serviceRunning);
        result.put("lastReceivedAt", owned ? p.getLong("lastReceivedAt", 0) : 0);
        result.put("lastDelayMs", owned ? p.getLong("lastDelayMs", 0) : 0);
        result.put("lastError", owned ? p.getString("lastError", "") : "");
        return result;
    }
    private static PendingIntent alarmIntent(Context context, int id, String token, long deadline, long revision, long ownerId) {
        Intent intent = new Intent(context, RestAlarmReceiver.class).setAction("cn.touful.jiansheng.REST_" + id);
        intent.putExtra("id", id).putExtra("ownerId", ownerId).putExtra("token", token)
            .putExtra("deadline", deadline).putExtra("revision", revision);
        return PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static PendingIntent openIntent(Context context, int id) {
        Intent open = new Intent(context, MainActivity.class).setAction("cn.touful.jiansheng.OPEN_REST")
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra("restNotification", true);
        return PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private static void arm(Context context, int id) {
        SharedPreferences p = prefs(context);
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        long owner = p.getLong(id == REST ? "ownerId" : TEST + ":ownerId", 0);
        PendingIntent operation = alarmIntent(context, id, p.getString(id + ":token", ""),
            p.getLong(id + ":deadline", 0), p.getLong(id + ":revision", 0), owner);
        manager.cancel(operation);
        if (!p.getBoolean(id + ":active", false)) return;
        JSObject permissions = status(context, owner);
        if (!permissions.optBoolean("enabled") || !permissions.optBoolean("exact")) return;
        // 组间休息是用户主动启动的到点闹钟，避免 allow-while-idle 的连续提醒限流。
        manager.setAlarmClock(new AlarmManager.AlarmClockInfo(p.getLong(id + ":deadline", 0), openIntent(context, id)), operation);
    }
    private static void save(SharedPreferences.Editor editor) {
        storage.write(() -> editor.putString("_durable_retry", java.util.UUID.randomUUID().toString()).commit());
    }
    /** 新 APK 首次接管已有 timer，仅导入一次；之后 TrainingRecovery 的旧镜像不再参与仲裁。 */
    static synchronized JSObject attach(Context context, long ownerId, JSObject legacy) {
        SharedPreferences p = prefs(context);
        long previousOwner = p.getLong("ownerId", 0);
        if (previousOwner != ownerId) {
            String oldToken = p.getString(REST + ":token", null);
            String legacyToken = legacy == null ? "" : legacy.optString("token", "");
            boolean adopt = RestAlarmPolicy.canAdopt(previousOwner, oldToken, legacyToken);
            JSObject initial = adopt ? legacy : new JSObject();
            boolean paused = adopt && initial.optBoolean("paused", false);
            long deadline = adopt ? number(initial, "endTs", 0) : 0;
            boolean finished = adopt && !paused && deadline <= System.currentTimeMillis();
            save(p.edit().putLong("ownerId", ownerId).putString(REST + ":token", adopt ? legacyToken : "")
                .putLong(REST + ":revision", p.getLong(REST + ":revision", 0) + 1)
                .putLong(REST + ":startedAt", number(initial, "startedAt", 0))
                .putInt(REST + ":totalSeconds", (int) number(initial, "totalSeconds", 90))
                .putBoolean(REST + ":paused", paused).putLong(REST + ":remaining", number(initial, "pausedRemaining", 0))
                .putLong(REST + ":deadline", deadline).putBoolean(REST + ":finished", finished)
                .putBoolean(REST + ":active", adopt && !paused && !finished).putString("lastError", ""));
            context.getSystemService(AlarmManager.class).cancel(alarmIntent(context, REST, "", 0, 0, ownerId));
            NotificationManagerCompat.from(context).cancel(REST);
        }
        refresh(context);
        return status(context, ownerId);
    }
    static synchronized JSObject update(Context context, JSObject data) {
        int id = (int) number(data, "id", 0);
        long owner = number(data, "ownerId", 0), deadline = number(data, "endTs", -1);
        String token = data.optString("token", "");
        boolean paused = data.optBoolean("paused", false);
        long remaining = number(data, "pausedRemaining", 0), expected = number(data, "expectedRevision", -1);
        if (id != REST && id != TEST) throw new IllegalArgumentException("无效的休息提醒状态");
        RestAlarmPolicy.validate(owner, token, paused, deadline, remaining, System.currentTimeMillis());
        SharedPreferences p = prefs(context);
        long revision = p.getLong(id + ":revision", 0);
        // 注销允许取消所属账号，不允许旧账号清理新账号的 timer 或测试提醒。
        boolean cancel = token.isEmpty();
        boolean owned = p.getLong(id == REST ? "ownerId" : TEST + ":ownerId", 0) == owner;
        if (!RestAlarmPolicy.accepts(id == TEST, owned, cancel, data.optBoolean("clearOwner", false), expected, revision)) {
            JSObject conflict = status(context, owner); conflict.put("accepted", false); conflict.put("scheduled", false);
            return conflict;
        }
        long startedAt = number(data, "startedAt", 0);
        int total = (int) number(data, "totalSeconds", 90);
        if (startedAt < 0 || total < 1 || total > 600) throw new IllegalArgumentException("无效的休息时长");
        boolean active = !cancel && !paused;
        save(p.edit().putLong(id + ":revision", revision + 1).putString(id + ":token", token)
            .putLong(id + ":deadline", deadline).putBoolean(id + ":active", active)
            .putLong(id + ":startedAt", startedAt).putInt(id + ":totalSeconds", total)
            .putBoolean(id + ":paused", paused).putLong(id + ":remaining", remaining)
            .putBoolean(id + ":finished", false).putLong(id + ":ownerId", owner)
            .putLong("lastScheduledAt", System.currentTimeMillis()).putString("lastError", ""));
        NotificationManagerCompat.from(context).cancel(id);
        try { arm(context, id); }
        catch (RuntimeException error) { save(p.edit().putString("lastError", "系统未接受精确提醒")); throw error; }
        if (id == REST) refreshService(context);
        JSObject result = status(context, owner);
        result.put("accepted", true); result.put("token", token); result.put("endTs", deadline);
        result.put("revision", revision + 1);
        result.put("scheduled", active && result.optBoolean("enabled") && result.optBoolean("exact"));
        return result;
    }
    static synchronized void refreshService(Context context) {
        RestTimerService.refresh(context);
    }
    static synchronized void showPausedNotification(Context context) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        SharedPreferences p = prefs(context);
        manager.cancel(PAUSED);
        if (p.getBoolean(REST + ":paused", false) && !p.getString(REST + ":token", "").isEmpty()) {
            try { manager.notify(PAUSED, countdownNotification(context)); }
            catch (SecurityException ignored) { /* 用户已撤销通知许可。 */ }
        }
    }
    static Notification countdownNotification(Context context) {
        channel(context);
        SharedPreferences p = prefs(context);
        boolean paused = p.getBoolean(REST + ":paused", false);
        long deadline = p.getLong(REST + ":deadline", 0), remaining = p.getLong(REST + ":remaining", 0);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, COUNTDOWN_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_rest).setContentTitle(paused ? "简练 · 休息已暂停" : "简练 · 组间休息")
            .setContentText(paused ? "剩余 " + ((remaining + 999) / 1000) + " 秒" : "到点提醒，可在通知栏暂停或跳过")
            .setContentIntent(openIntent(context, COUNTDOWN)).setOnlyAlertOnce(true).setSilent(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(!paused).setPriority(NotificationCompat.PRIORITY_LOW).setCategory(NotificationCompat.CATEGORY_STOPWATCH);
        if (!paused) {
            builder.setWhen(deadline).setShowWhen(true);
            if (Build.VERSION.SDK_INT >= 24) builder.setUsesChronometer(true).setChronometerCountDown(true);
        }
        builder.addAction(0, paused ? "继续" : "暂停", controlIntent(context, paused ? "resume" : "pause"));
        builder.addAction(0, "跳过", controlIntent(context, "skip"));
        return builder.build();
    }
    static PendingIntent controlIntent(Context context, String action) {
        SharedPreferences p = prefs(context);
        long revision = p.getLong(REST + ":revision", 0);
        String token = p.getString(REST + ":token", "");
        Intent intent = new Intent(context, RestAlarmReceiver.class).setAction(CONTROL)
            .setData(new Uri.Builder().scheme("jianlian-rest").authority("control").appendPath(token)
                .appendPath(Long.toString(revision)).appendPath(action).build())
            .putExtra("control", action).putExtra("token", token).putExtra("revision", revision)
            .putExtra("ownerId", p.getLong("ownerId", 0));
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static synchronized void control(Context context, Intent intent) {
        SharedPreferences p = prefs(context);
        if (intent.getLongExtra("ownerId", -1) != p.getLong("ownerId", 0)
            || intent.getLongExtra("revision", -1) != p.getLong(REST + ":revision", 0)
            || !p.getString(REST + ":token", "").equals(intent.getStringExtra("token"))) return;
        if (p.getBoolean(REST + ":finished", false) || p.getString(REST + ":token", "").isEmpty()) return;
        String action = intent.getStringExtra("control");
        boolean paused = p.getBoolean(REST + ":paused", false);
        if ("pause".equals(action) && p.getLong(REST + ":deadline", 0) <= System.currentTimeMillis()) {
            deliverLatest(context, "control"); return;
        }
        if ((!"pause".equals(action) && !"resume".equals(action) && !"skip".equals(action))
            || ("pause".equals(action) && paused) || ("resume".equals(action) && !paused)) return;
        JSObject data = new JSObject(); data.put("id", REST); data.put("ownerId", p.getLong("ownerId", 0));
        data.put("token", "skip".equals(action) ? "" : p.getString(REST + ":token", ""));
        data.put("expectedRevision", p.getLong(REST + ":revision", 0));
        data.put("startedAt", p.getLong(REST + ":startedAt", 0)); data.put("totalSeconds", p.getInt(REST + ":totalSeconds", 90));
        data.put("paused", "pause".equals(action));
        data.put("pausedRemaining", "pause".equals(action) ? Math.max(0, p.getLong(REST + ":deadline", 0) - System.currentTimeMillis()) : 0);
        data.put("endTs", "resume".equals(action) ? System.currentTimeMillis() + p.getLong(REST + ":remaining", 0) : 0);
        update(context, data); changed(context);
    }
    private static void changed(Context context) { context.sendBroadcast(new Intent(CHANGED).setPackage(context.getPackageName())); }
    static synchronized void deliverLatest(Context context, String source) {
        deliver(context, completion(prefs(context), REST, source));
    }
    private static Intent completion(SharedPreferences p, int id, String source) {
        return new Intent().putExtra("id", id).putExtra("token", p.getString(id + ":token", ""))
            .putExtra("deadline", p.getLong(id + ":deadline", 0)).putExtra("revision", p.getLong(id + ":revision", 0))
            .putExtra("ownerId", p.getLong(id == REST ? "ownerId" : TEST + ":ownerId", 0)).putExtra("source", source);
    }
    static synchronized void deliver(Context context, Intent intent) {
        int id = intent.getIntExtra("id", 0);
        if (id != REST && id != TEST) return;
        SharedPreferences p = prefs(context);
        String token = intent.getStringExtra("token");
        long deadline = intent.getLongExtra("deadline", 0), revision = intent.getLongExtra("revision", -1);
        if (!p.getBoolean(id + ":active", false) || token == null || !token.equals(p.getString(id + ":token", ""))
            || deadline != p.getLong(id + ":deadline", 0) || revision != p.getLong(id + ":revision", 0)
            || intent.getLongExtra("ownerId", -1) != p.getLong(id == REST ? "ownerId" : TEST + ":ownerId", 0)
            || System.currentTimeMillis() < deadline) return;
        long now = System.currentTimeMillis();
        // 服务截止回调、系统闹钟与网页前台兜底原子争用同一状态，最多提醒一次。
        save(p.edit().putBoolean(id + ":active", false).putBoolean(id + ":finished", true)
            .putBoolean(id + ":paused", false).putLong(id + ":revision", revision + 1)
            .putString("deliveredToken", token).putLong("lastReceivedAt", now).putLong("lastDelayMs", Math.max(0, now - deadline))
            .putString("lastSource", intent.getStringExtra("source") == null ? "alarm" : intent.getStringExtra("source")));
        context.getSystemService(AlarmManager.class).cancel(alarmIntent(context, id, token, deadline, revision, intent.getLongExtra("ownerId", 0)));
        if (id == REST) refreshService(context);
        // Android8+统一交给渠道，尊重用户静音、自选铃声和震动；不另开播放器绕过选择。
        boolean foregroundSound = Build.VERSION.SDK_INT < 26 && currentForeground(deadline) && playForegroundSound(context);
        channel(context);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_rest).setContentTitle(id == TEST ? "简练 · 提醒测试" : "简练 · 休息结束")
            .setContentText(id == TEST ? "后台提醒已到达" : "可以开始下一组，点击返回训练页")
            .setPriority(NotificationCompat.PRIORITY_HIGH).setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setAutoCancel(true).setContentIntent(openIntent(context, id));
        if (Build.VERSION.SDK_INT < 26) builder.setSound(sound(context), AudioManager.STREAM_ALARM).setVibrate(new long[] { 0, 300, 100, 300 });
        if (foregroundSound) builder.setSilent(true);
        try { NotificationManagerCompat.from(context).notify(id, builder.build()); save(p.edit().putLong("lastNotifiedAt", System.currentTimeMillis())); }
        catch (SecurityException error) { save(p.edit().putString("lastError", "系统拒绝结束通知，请检查通知权限")); }
        if (id == REST) changed(context);
    }
    private static boolean playForegroundSound(Context context) {
        MediaPlayer player;
        try { player = MediaPlayer.create(context, R.raw.rest_end,
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(), 0); }
        catch (RuntimeException error) { return false; }
        if (player == null) return false;
        Handler handler = new Handler(Looper.getMainLooper());
        Runnable release = player::release;
        player.setOnCompletionListener(done -> { handler.removeCallbacks(release); done.release(); });
        player.setOnErrorListener((done, what, extra) -> { handler.removeCallbacks(release); done.release(); return true; });
        try {
            player.start(); handler.postDelayed(release, 5000);
            try {
                android.os.Vibrator vibrator = context.getSystemService(android.os.Vibrator.class);
                if (vibrator != null && vibrator.hasVibrator()) vibrator.vibrate(new long[] { 0, 80, 60, 80 }, -1);
            } catch (RuntimeException ignored) { /* 触觉失败不影响已开始播放的提示音。 */ }
            return true;
        }
        catch (RuntimeException error) { player.release(); return false; }
    }
    static synchronized boolean completeForeground(Context context, long owner, String token, long deadline) {
        SharedPreferences p = prefs(context);
        if (!currentForeground(deadline) || owner != p.getLong("ownerId", 0)
            || !p.getBoolean(REST + ":active", false) || !token.equals(p.getString(REST + ":token", ""))
            || deadline != p.getLong(REST + ":deadline", 0)) return false;
        deliverLatest(context, "foreground");
        return !p.getBoolean(REST + ":active", false);
    }
    /** 活动进程查询不能无声消费到点状态；所有交付仍争用同一原子入口。 */
    static synchronized void refresh(Context context) { reconcile(context, false); }
    static synchronized void restore(Context context) { reconcile(context, true); }
    private static void reconcile(Context context, boolean coldStart) {
        SharedPreferences p = prefs(context);
        for (int id : new int[] { REST, TEST }) {
            if (!p.getBoolean(id + ":active", false)) continue;
            RestAlarmPolicy.Recovery action = RestAlarmPolicy.recover(p.getLong(id + ":deadline", 0), System.currentTimeMillis(), coldStart);
            if (action == RestAlarmPolicy.Recovery.DELIVER) {
                deliver(context, completion(p, id, "status"));
            } else if (action == RestAlarmPolicy.Recovery.EXPIRE) {
                // 重启时不补播过期提醒；保留已结束状态供页面一次恢复。
                save(p.edit().putBoolean(id + ":active", false).putBoolean(id + ":finished", true)
                    .putLong(id + ":revision", p.getLong(id + ":revision", 0) + 1));
                context.getSystemService(AlarmManager.class).cancel(alarmIntent(context, id, "", 0, 0, 0));
            } else {
                try { arm(context, id); }
                catch (RuntimeException error) { save(p.edit().putString("lastError", "精确提醒恢复失败，请检查权限")); }
            }
        }
        if (p.getLong("ownerId", 0) > 0) refreshService(context);
    }
    static synchronized void clearLegacy(Context context) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        for (int id : new int[] { REST, TEST }) {
            Intent legacy = new Intent().setClassName(context, "com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher");
            int flags = PendingIntent.FLAG_NO_CREATE | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent existing = PendingIntent.getBroadcast(context, id, legacy, flags);
            if (existing != null) { manager.cancel(existing); existing.cancel(); }
        }
        context.getSharedPreferences("NOTIFICATION_STORE", Context.MODE_PRIVATE).edit().remove("9101").remove("9102").commit();
    }
}
