package com.woorikkiri.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.os.Handler;
import android.os.Looper;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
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
 *  pickSound({ current }) 휴대폰 알람 소리 고르기 창 → { sound, name }
 *  preview({ sound }) / stopPreview()  소리 미리 듣기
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

    // ----- 소리 고르기·미리 듣기 -----
    private MediaPlayer preview;

    /** 휴대폰 알람 소리 고르기 창 → { sound: 'uri:…' | 'system', name } (취소하면 { cancelled: true }) */
    @PluginMethod
    public void pickSound(PluginCall call) {
        stopPreviewPlayer();
        Intent it = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALARM)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "알람 소리")
            .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false);
        String cur = call.getString("current", "");
        if (cur != null && cur.startsWith("uri:")) {
            it.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, Uri.parse(cur.substring(4)));
        }
        startActivityForResult(call, it, "pickSoundResult");
    }

    @ActivityCallback
    private void pickSoundResult(PluginCall call, ActivityResult result) {
        JSObject o = new JSObject();
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            o.put("cancelled", true);
            call.resolve(o);
            return;
        }
        Uri uri = data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
        Uri def = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (uri == null || uri.equals(def) || Settings.System.DEFAULT_ALARM_ALERT_URI.equals(uri)) {
            o.put("sound", "system");
            o.put("name", "");
        } else {
            String name = "";
            try {
                Ringtone r = RingtoneManager.getRingtone(getContext(), uri);
                if (r != null) name = r.getTitle(getContext());
            } catch (Exception ignored) {}
            if (name.length() > 100) name = name.substring(0, 100);
            o.put("sound", "uri:" + uri);
            o.put("name", name);
        }
        call.resolve(o);
    }

    /** 소리 미리 듣기 (지금 알람 음량으로 4초) */
    @PluginMethod
    public void preview(PluginCall call) {
        stopPreviewPlayer();
        if (AlarmService.isRinging()) { call.resolve(); return; }
        preview = AlarmService.makePlayer(getContext(), call.getString("sound", "system"), true);
        if (preview == null) { call.reject("소리를 열 수 없어요"); return; }
        preview.start();
        final MediaPlayer p = preview;
        new Handler(Looper.getMainLooper()).postDelayed(() -> { if (preview == p) stopPreviewPlayer(); }, 4000);
        call.resolve();
    }

    @PluginMethod
    public void stopPreview(PluginCall call) {
        stopPreviewPlayer();
        call.resolve();
    }

    private void stopPreviewPlayer() {
        if (preview == null) return;
        try { preview.stop(); } catch (Exception ignored) {}
        preview.release();
        preview = null;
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
