package com.woorikkiri.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
// 소리 고르기·미리 듣기는 WakeAlarmPlugin 에서 makePlayer / soundUri 를 같이 쓴다
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import org.json.JSONObject;

/**
 * ⏰ 알람 울리기
 *  - 알람 음량을 최대로 올리고 반복 재생 + 진동 (끝나면 원래 음량으로)
 *  - 잠금 화면 위로 미션 화면을 띄우는 전체 화면 알림
 *  - 웹앱에서 화면을 터치하면 touch() → 소리·진동을 멈추고, 10초 동안 터치가 없으면 다시 울린다
 *  - hold(true): 순서 기억에서 색을 보여 주는 동안처럼 터치가 없어도 조용히 기다릴 때
 *  - 미션을 다 풀면 stop() 으로 완전히 끈다
 *  - 안전장치: 인증 시간 + 60분이 지나면 저절로 꺼진다 (인터넷이 끊겨 미션을 못 열 때)
 */
public class AlarmService extends Service {
    static final String ACTION_RING = "ring";
    static final String CHANNEL = "wake_alarm";
    static final int NOTIF_ID = 7001;
    static final long QUIET_MS = 10_000;

    private static AlarmService instance;
    private static String current; // 울리는 알람 JSON

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private Vibrator vibrator;
    private PowerManager.WakeLock wakeLock;
    private int savedVolume = -1;
    private boolean holding = false;

    private final Runnable reRing = this::startSound;
    private final Runnable autoStop = this::stopAll;

    // ----- 플러그인에서 부르는 것 -----
    static boolean isRinging() { return instance != null && current != null; }
    static String currentAlarm() { return current; }

    static void touch() {
        AlarmService s = instance;
        if (s != null) s.handler.post(() -> { s.holding = false; s.quiet(); });
    }

    static void hold(boolean on) {
        AlarmService s = instance;
        if (s == null) return;
        s.handler.post(() -> {
            s.holding = on;
            s.quiet();
        });
    }

    static void stop(Context ctx) {
        AlarmService s = instance;
        if (s != null) s.handler.post(s::stopAll);
        else ctx.stopService(new Intent(ctx, AlarmService.class));
    }

    // ----- 서비스 -----
    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        if (Build.VERSION.SDK_INT >= 31) {
            vibrator = ((VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE)).getDefaultVibrator();
        } else {
            vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String alarm = intent != null ? intent.getStringExtra("alarm") : null;
        if (alarm == null) { stopAll(); return START_NOT_STICKY; }
        if (player != null) { player.release(); player = null; } // 다른 알람이 이어서 울리면 그 알람 소리로
        current = alarm;
        JSONObject a;
        try { a = new JSONObject(alarm); } catch (Exception e) { a = new JSONObject(); }

        Notification n = buildNotification(a);
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0;
        ServiceCompat.startForeground(this, NOTIF_ID, n, type);

        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "woorikkiri:alarm");
            wakeLock.setReferenceCounted(false);
        }
        int windowMin = a.optInt("windowMin", 10);
        wakeLock.acquire((windowMin + 61) * 60_000L);

        holding = false;
        startSound();
        handler.removeCallbacks(autoStop);
        handler.postDelayed(autoStop, (windowMin + 60) * 60_000L);

        // 앱이 열려 있으면 바로 미션 화면으로
        WakeAlarmPlugin.emitRinging(alarm);
        return START_NOT_STICKY;
    }

    private void startSound() {
        handler.removeCallbacks(reRing);
        if (holding || current == null) return;
        AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (savedVolume < 0) savedVolume = audio.getStreamVolume(AudioManager.STREAM_ALARM);
        audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
        if (player == null) {
            String sound = "system";
            try { sound = new JSONObject(current).optString("sound", "system"); } catch (Exception ignored) {}
            player = makePlayer(this, sound, true);
            if (player == null) player = makePlayer(this, "system", true); // 고른 소리를 못 열면 기본 알람 소리
        }
        if (player != null && !player.isPlaying()) player.start();
        if (vibrator != null && vibrator.hasVibrator()) {
            long[] pattern = {0, 800, 400, 800, 400};
            if (Build.VERSION.SDK_INT >= 33) {
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0),
                    new android.os.VibrationAttributes.Builder().setUsage(android.os.VibrationAttributes.USAGE_ALARM).build());
            } else {
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0),
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
            }
        }
    }

    /** 소리 주소: 'system' 휴대폰 기본 알람 / 'app:이름' res/raw/alarm_이름 / 'uri:주소' 휴대폰에서 고른 소리 */
    static Uri soundUri(Context ctx, String sound) {
        if (sound != null && sound.startsWith("app:")) {
            String name = "alarm_" + sound.substring(4);
            int id = ctx.getResources().getIdentifier(name, "raw", ctx.getPackageName());
            if (id != 0) return Uri.parse("android.resource://" + ctx.getPackageName() + "/" + id);
        }
        if (sound != null && sound.startsWith("uri:")) return Uri.parse(sound.substring(4));
        Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        return uri != null ? uri : RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
    }

    /** 알람 음량(USAGE_ALARM)으로 소리를 준비한다. 못 열면 null */
    static MediaPlayer makePlayer(Context ctx, String sound, boolean loop) {
        try {
            MediaPlayer p = new MediaPlayer();
            p.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            p.setDataSource(ctx, soundUri(ctx, sound));
            p.setLooping(loop);
            p.prepare();
            return p;
        } catch (Exception e) {
            return null;
        }
    }

    /** 소리·진동을 멈추고, (기다리는 중이 아니면) 10초 뒤 다시 울린다 */
    private void quiet() {
        if (current == null) return;
        if (player != null && player.isPlaying()) player.pause();
        if (vibrator != null) vibrator.cancel();
        handler.removeCallbacks(reRing);
        if (!holding) handler.postDelayed(reRing, QUIET_MS);
    }

    private void stopAll() {
        handler.removeCallbacks(reRing);
        handler.removeCallbacks(autoStop);
        String was = current;
        current = null;
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            player.release();
            player = null;
        }
        if (vibrator != null) vibrator.cancel();
        if (savedVolume >= 0) {
            AudioManager audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            audio.setStreamVolume(AudioManager.STREAM_ALARM, savedVolume, 0);
            savedVolume = -1;
        }
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
        if (was != null) WakeAlarmPlugin.emitStopped();
    }

    private Notification buildNotification(JSONObject a) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "기상 알람", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("기상 시간에 울리는 알람 (미션을 풀어야 꺼져요)");
            ch.setSound(null, null);          // 소리는 서비스가 직접 낸다
            ch.enableVibration(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.setBypassDnd(true);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("wakeAlarm", true);
        PendingIntent pi = PendingIntent.getActivity(this, 2000, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String label = a.optString("label", "");
        String title = "⏰ " + a.optString("time", "") + (label.isEmpty() ? " 기상 알람" : " " + label);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText("미션을 풀어야 알람이 꺼져요")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(pi)
            .setFullScreenIntent(pi, true)
            .build();
    }

    @Override
    public void onDestroy() {
        if (current != null) stopAll();
        instance = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
