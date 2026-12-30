package cn.touful.jiansheng;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;

/** 系统绘制倒计时；只有状态变化和一次截止回调，没有每秒写盘或发包。 */
public class RestTimerService extends Service {
    private static RestTimerService current;
    private static boolean starting;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable deadlineTask;
    private int lastStartId;

    static boolean isIdle() {
        synchronized (RestAlarm.class) { return current == null && !starting; }
    }

    static void refresh(Context context) {
        synchronized (RestAlarm.class) {
            if (current != null) {
                RestTimerService service = current;
                service.handler.post(service::refreshState);
            } else if (!starting && RestAlarm.snapshot(context).optBoolean("running")
                && !RestAlarm.snapshot(context).optBoolean("paused")) {
                starting = true;
                try { ContextCompat.startForegroundService(context, new Intent(context, RestTimerService.class)); }
                catch (RuntimeException error) {
                    starting = false;
                    context.getSharedPreferences("RestAlarm", MODE_PRIVATE).edit()
                        .putString("lastError", "倒计时服务未启动，系统闹钟仍保留").commit();
                }
            } else if (!starting) RestAlarm.showPausedNotification(context);
            // 启动中的服务必须先完成前台注册；不在这里 stopService，避免 Android 终止进程。
        }
    }
    @Override public void onCreate() {
        super.onCreate();
        promote(); // 注册不读取计时快照，不会被正在保存状态的原生任务阻塞。
        synchronized (RestAlarm.class) { current = this; starting = false; RestAlarm.serviceRunning = true; }
    }
    private void promote() {
        RestAlarm.channel(this);
        android.app.Notification notification = new NotificationCompat.Builder(this, RestAlarm.COUNTDOWN_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_rest).setContentTitle("简练 · 组间休息")
            .setContentText("正在更新休息状态").setOngoing(true).setSilent(true).setOnlyAlertOnce(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(RestAlarm.COUNTDOWN, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(RestAlarm.COUNTDOWN, notification);
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        lastStartId = startId;
        synchronized (RestAlarm.class) {
            current = this; starting = false;
            if (!RestAlarm.serviceRunning) { promote(); RestAlarm.serviceRunning = true; }
        }
        refreshState();
        return START_STICKY;
    }
    private void refreshState() {
        synchronized (RestAlarm.class) {
            if (current != this) return;
            if (deadlineTask != null) handler.removeCallbacks(deadlineTask);
            JSObject state = RestAlarm.snapshot(this);
            if (!state.optBoolean("running") || state.optBoolean("paused")) {
                stopForeground(true);
                NotificationManagerCompat.from(this).cancel(RestAlarm.COUNTDOWN);
                current = null; RestAlarm.serviceRunning = false;
                RestAlarm.showPausedNotification(this);
                stopSelfResult(lastStartId);
                return;
            }
            NotificationManagerCompat.from(this).cancel(RestAlarm.PAUSED);
            NotificationManagerCompat.from(this).notify(RestAlarm.COUNTDOWN, RestAlarm.countdownNotification(this));
            long deadline = ((Number) state.opt("endTs")).longValue();
            Intent completion = new Intent().putExtra("id", RestAlarm.REST).putExtra("token", state.getString("token"))
                .putExtra("ownerId", ((Number) state.opt("ownerId")).longValue())
                .putExtra("revision", ((Number) state.opt("revision")).longValue())
                .putExtra("deadline", deadline).putExtra("source", "service");
            deadlineTask = () -> RestAlarm.deliver(this, completion);
            handler.postDelayed(deadlineTask, Math.max(0, deadline - System.currentTimeMillis()));
        }
    }
    @Override public void onDestroy() {
        if (deadlineTask != null) handler.removeCallbacks(deadlineTask);
        synchronized (RestAlarm.class) {
            if (current == this) { current = null; RestAlarm.serviceRunning = false; }
        }
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
