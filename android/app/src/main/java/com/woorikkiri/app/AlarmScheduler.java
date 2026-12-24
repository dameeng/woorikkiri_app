package com.woorikkiri.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 웹앱이 넘겨 준 기상 알람 목록을 저장하고, 알람마다 다음 울릴 시각을 AlarmManager 에 맞춘다.
 * 알람 JSON: { id, time: "HH:MM", days: [0(일)~6(토)], label, windowMin, skipDay: "YYYY-MM-DD" | null }
 *  - skipDay: 그날은 이미 인증해서 울리지 않을 날
 * setAlarmClock 은 절전(Doze) 중에도 제시간에 울리고, 상태 표시줄에 알람 아이콘이 뜬다.
 */
public final class AlarmScheduler {
    static final String PREFS = "wake_alarms";
    static final String KEY_LIST = "list";
    static final String KEY_COUNT = "scheduled";
    static final int MAX = 10;

    private AlarmScheduler() {}

    /** 목록을 저장하고 다시 맞춘다 */
    static void save(Context ctx, JSONArray alarms) {
        prefs(ctx).edit().putString(KEY_LIST, alarms.toString()).apply();
        reschedule(ctx);
    }

    static JSONArray load(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_LIST, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    /** 저장된 목록으로 모든 알람을 다시 맞춘다 (부팅·시간 변경·알람이 울린 뒤에도 부른다) */
    static void reschedule(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        int old = prefs(ctx).getInt(KEY_COUNT, MAX);
        for (int i = 0; i < Math.max(old, MAX); i++) am.cancel(firePending(ctx, i, null));

        JSONArray list = load(ctx);
        int n = 0;
        for (int i = 0; i < list.length() && i < MAX; i++) {
            JSONObject a = list.optJSONObject(i);
            if (a == null) continue;
            long at = nextTrigger(a, System.currentTimeMillis());
            if (at <= 0) continue;
            PendingIntent show = PendingIntent.getActivity(ctx, 1000 + i,
                new Intent(ctx, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            try {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), firePending(ctx, i, a));
                n = i + 1;
            } catch (SecurityException e) {
                // 정확한 알람 권한이 없으면 맞추지 못한다 (WakeAlarmPlugin.status 로 웹에 알린다)
            }
        }
        prefs(ctx).edit().putInt(KEY_COUNT, Math.max(n, list.length())).apply();
    }

    /** 다음 울릴 시각(ms). 8일 안에 없으면 0 */
    static long nextTrigger(JSONObject a, long now) {
        String time = a.optString("time", "07:00");
        int hh = Integer.parseInt(time.substring(0, 2));
        int mm = Integer.parseInt(time.substring(3, 5));
        JSONArray days = a.optJSONArray("days");
        String skip = a.optString("skipDay", "");
        SimpleDateFormat ymd = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        for (int i = 0; i < 8; i++) {
            Calendar c = Calendar.getInstance();
            c.setTimeInMillis(now);
            c.add(Calendar.DAY_OF_YEAR, i);
            c.set(Calendar.HOUR_OF_DAY, hh);
            c.set(Calendar.MINUTE, mm);
            c.set(Calendar.SECOND, 0);
            c.set(Calendar.MILLISECOND, 0);
            int dow = c.get(Calendar.DAY_OF_WEEK) - 1; // 0 = 일요일
            if (!contains(days, dow)) continue;
            if (c.getTimeInMillis() <= now) continue;
            if (skip.equals(ymd.format(c.getTime()))) continue;
            return c.getTimeInMillis();
        }
        return 0;
    }

    private static boolean contains(JSONArray arr, int v) {
        if (arr == null) return false;
        for (int i = 0; i < arr.length(); i++) if (arr.optInt(i, -1) == v) return true;
        return false;
    }

    private static PendingIntent firePending(Context ctx, int slot, JSONObject a) {
        Intent it = new Intent(ctx, AlarmReceiver.class).setAction("com.woorikkiri.app.WAKE_ALARM");
        if (a != null) it.putExtra("alarm", a.toString());
        return PendingIntent.getBroadcast(ctx, slot, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
