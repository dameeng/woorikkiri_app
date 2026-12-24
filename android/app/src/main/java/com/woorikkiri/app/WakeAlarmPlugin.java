package com.woorikkiri.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;

/**
 * 웹앱(src/lib/nativeAlarm.js) ↔ 안드로이드 알람
 *  setAlarms({ alarms })  켜진 알람 목록을 맞춤
 *  touch()                화면을 만졌다 → 소리 끔, 10초 뒤 다시
 *  hold({ on })           터치 없이 조용히 기다리기 (순서 기억 보여 주는 중)
 *  stop()                 미션을 다 풀었다 → 완전히 끔
 *  status()               울리는 중인지 + 권한 상태
 *  requestNotifications() 알림 권한 요청 (안드로이드 13+)
 *  openSettings({ which }) 'fullscreen' | 'exact' | 'app' 설정 화면 열기
 *  이벤트: 'ringing' { alarm }, 'stopped'
 */
@CapacitorPlugin(
    name = "WakeAlarm",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class WakeAlarmPlugin extends Plugin {
    private static WakeAlarmPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    static void emitRinging(String alarm) {
        WakeAlarmPlugin p = instance;
        if (p == null) return;
        JSObject data = new JSObject();
        data.put("alarm", alarm);
        p.notifyListeners("ringing", data, true);
    }

    static void emitStopped() {
        WakeAlarmPlugin p = instance;
        if (p != null) p.notifyListeners("stopped", new JSObject());
    }

    @PluginMethod
    public void setAlarms(PluginCall call) {
        JSArray arr = call.getArray("alarms", new JSArray());
        try {
            AlarmScheduler.save(getContext(), new JSONArray(arr.toString()));
            call.resolve(statusObject());
        } catch (Exception e) {
            call.reject("알람을 맞추지 못했어요: " + e.getMessage());
        }
    }

    @PluginMethod
    public void touch(PluginCall call) {
        AlarmService.touch();
        call.resolve();
    }

    @PluginMethod
    public void hold(PluginCall call) {
        AlarmService.hold(Boolean.TRUE.equals(call.getBoolean("on", true)));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        AlarmService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(statusObject());
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(statusObject());
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback");
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        call.resolve(statusObject());
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String which = call.getString("which", "app");
        Context ctx = getContext();
        Uri pkg = Uri.parse("package:" + ctx.getPackageName());
        Intent it;
        if ("fullscreen".equals(which) && Build.VERSION.SDK_INT >= 34) {
            it = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg);
        } else if ("exact".equals(which) && Build.VERSION.SDK_INT >= 31) {
            it = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg);
        } else {
            it = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg);
        }
        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(it);
        } catch (Exception e) {
            ctx.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        call.resolve();
    }

    private JSObject statusObject() {
        Context ctx = getContext();
        JSObject o = new JSObject();
        o.put("ringing", AlarmService.isRinging());
        o.put("alarm", AlarmService.currentAlarm());
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        o.put("notifications", nm.areNotificationsEnabled());
        o.put("fullScreen", Build.VERSION.SDK_INT < 34 || nm.canUseFullScreenIntent());
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        o.put("exact", Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms());
        return o;
    }
}
