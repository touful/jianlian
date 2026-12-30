package cn.touful.jiansheng;

import android.os.Bundle;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onResume() {
        super.onResume();
        RestAlarm.setForeground(true);
        hideStatusBar();
    }
    @Override public void onPause() { RestAlarm.setForeground(false); super.onPause(); }
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(TrainingStoragePlugin.class);
        registerPlugin(ReminderSettingsPlugin.class);
        registerPlugin(RestAlarmPlugin.class);
        super.onCreate(savedInstanceState);
        hideStatusBar();
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideStatusBar();
    }

    private void hideStatusBar() {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        // 下拉可临时查看通知，系统会自动收起；底部导航保持可用。
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.statusBars());
    }
}
