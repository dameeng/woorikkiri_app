// =====================================================================
// 📱 안드로이드 앱(APK)에서만: 진짜 알람 (android/app/src/main/java/.../WakeAlarmPlugin.java)
//   - 켜진 기상 알람을 휴대폰 알람으로 맞춘다 (이미 오늘 인증한 알람은 내일부터)
//   - 울리는 중에 화면을 만지면 소리를 끄고, 10초 동안 안 만지면 다시 울린다
//   - 미션을 다 풀면 완전히 끈다
// 웹(브라우저·PWA)에서는 아무것도 하지 않는다.
// =====================================================================
import { Capacitor, registerPlugin } from '@capacitor/core';
import { kstNow } from '../wake/rules';

export const isNativeApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const WakeAlarm = registerPlugin('WakeAlarm');

/** 켜진 알람을 휴대폰 알람으로 맞춘다. 돌려주는 값: 권한 상태 { notifications, fullScreen, exact } | null */
export async function syncNativeAlarms(alarms, logs) {
  if (!isNativeApp()) return null;
  const today = kstNow().day;
  const list = alarms.filter((a) => a.enabled).map((a) => ({
    id: a.id, time: a.wakeTime, days: a.days, label: a.label || '', windowMin: a.windowMin, sound: a.sound || 'system',
    skipDay: logs.some((l) => l.alarmId === a.id && l.day === today) ? today : null,
  }));
  try { return await WakeAlarm.setAlarms({ alarms: list }); } catch { return null; }
}

export async function nativeAlarmStatus() {
  if (!isNativeApp()) return null;
  try { return await WakeAlarm.status(); } catch { return null; }
}

let lastTouch = 0;
/** 화면을 만졌다 (1초에 한 번만 보낸다) */
export function touchNativeAlarm() {
  if (!isNativeApp()) return;
  const t = Date.now();
  if (t - lastTouch < 1000) return;
  lastTouch = t;
  WakeAlarm.touch().catch(() => {});
}

/** 터치 없이 조용히 기다리기 (순서 기억에서 색을 보여 주는 동안) */
export function holdNativeAlarm(on) {
  if (!isNativeApp()) return;
  lastTouch = 0;
  WakeAlarm.hold({ on }).catch(() => {});
}

export function stopNativeAlarm() {
  if (!isNativeApp()) return;
  WakeAlarm.stop().catch(() => {});
}

/** 휴대폰 알람 소리 고르기 창 → { sound, name } | null(취소) */
export async function pickNativeSound(current) {
  if (!isNativeApp()) return null;
  try {
    const r = await WakeAlarm.pickSound({ current });
    return r.cancelled ? null : r;
  } catch { return null; }
}

/** 소리 미리 듣기. 앱에서는 알람 음량으로(휴대폰 소리도 됨), 웹에서는 전용 소리만 */
let webAudio = null;
export function previewSound(sound) {
  stopSoundPreview();
  if (isNativeApp()) { WakeAlarm.preview({ sound }).catch(() => {}); return true; }
  if (!sound?.startsWith('app:')) return false;
  webAudio = new Audio(`${import.meta.env.BASE_URL}sounds/alarm_${sound.slice(4)}.wav`);
  webAudio.loop = true;
  webAudio.play().catch(() => {});
  const mine = webAudio;
  setTimeout(() => { if (webAudio === mine) stopSoundPreview(); }, 4000);
  return true;
}
export function stopSoundPreview() {
  if (webAudio) { webAudio.pause(); webAudio = null; }
  if (isNativeApp()) WakeAlarm.stopPreview().catch(() => {});
}

export const requestNativeNotifications = () => (isNativeApp() ? WakeAlarm.requestNotifications().catch(() => null) : null);
export const openNativeSettings = (which) => (isNativeApp() ? WakeAlarm.openSettings({ which }).catch(() => {}) : null);

/** 알람이 울리기 시작하면 cb({ alarm }) — 해제 함수를 돌려준다 */
export function onNativeAlarm(event, cb) {
  if (!isNativeApp()) return () => {};
  const h = WakeAlarm.addListener(event, cb);
  return () => { h.then((x) => x.remove()).catch(() => {}); };
}
