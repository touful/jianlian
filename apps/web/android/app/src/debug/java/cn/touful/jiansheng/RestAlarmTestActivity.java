package cn.touful.jiansheng;

import android.app.Activity;

/** 原生专项的可见窗口；不启动 WebView，不访问正式 API，只随 debug 包构建。 */
public class RestAlarmTestActivity extends Activity {
    @Override protected void onResume() { super.onResume(); RestAlarm.setForeground(true); }
    @Override protected void onPause() { RestAlarm.setForeground(false); super.onPause(); }
}
