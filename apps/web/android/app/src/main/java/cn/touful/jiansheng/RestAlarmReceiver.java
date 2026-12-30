package cn.touful.jiansheng;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class RestAlarmReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) RestAlarm.restore(context);
        else if (RestAlarm.CONTROL.equals(intent.getAction())) RestAlarm.control(context, intent);
        else if (Intent.ACTION_TIME_CHANGED.equals(intent.getAction())) RestAlarm.restore(context);
        else RestAlarm.deliver(context, intent);
    }
}
