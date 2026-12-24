package com.woorikkiri.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/** 알람 시각이 되면: 울리는 서비스를 켜고, 다음 알람을 다시 맞춘다 */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String alarm = intent.getStringExtra("alarm");
        if (alarm != null) {
            Intent svc = new Intent(ctx, AlarmService.class).setAction(AlarmService.ACTION_RING).putExtra("alarm", alarm);
            ContextCompat.startForegroundService(ctx, svc);
        }
        AlarmScheduler.reschedule(ctx);
    }
}
