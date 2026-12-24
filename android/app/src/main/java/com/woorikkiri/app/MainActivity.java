package com.woorikkiri.app;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(WakeAlarmPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        updateLockScreen();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        updateLockScreen();
        // 알람 알림을 눌러 들어왔으면 웹앱에 다시 알려 미션 화면을 연다
        if (AlarmService.isRinging()) WakeAlarmPlugin.emitRinging(AlarmService.currentAlarm());
    }

    @Override
    public void onResume() {
        super.onResume();
        updateLockScreen();
    }

    /** 알람이 울리는 동안만 잠금 화면 위로 뜨고 화면을 켠다 */
    private void updateLockScreen() {
        boolean on = AlarmService.isRinging();
        if (android.os.Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(on);
            setTurnScreenOn(on);
        } else if (on) {
            getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
    }
}
