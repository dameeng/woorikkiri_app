package com.woorikkiri.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 휴대폰을 다시 켜거나, 시간·시간대가 바뀌거나, 앱을 업데이트하면 알람을 다시 맞춘다 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        AlarmScheduler.reschedule(ctx);
    }
}
