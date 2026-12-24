// ⏰ 기상 미션 규칙 (서버 supabase/migrations/021_기상_미션.sql 과 같은 계산)
// 시각은 모두 한국 시간. 'HH:MM' 문자열과 "하루 중 몇 분째" 숫자로 다룬다.
import { addDays, kstDate } from '../lib/date';

export const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export const DEFAULT_WAKE = { wakeTime: '07:00', days: [1, 2, 3, 4, 5], windowMin: 10, method: 'photo', enabled: true };
export const EARLY_MIN = 30; // 목표 30분 전부터 인증 가능

export const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toHHMM = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** 지금 한국 시간: { day: 'YYYY-MM-DD', min: 하루 중 분, sec, dow: 0(일)~6 } */
export function kstNow(d = new Date()) {
  const k = new Date(d.getTime() + 9 * 3600e3);
  return { day: kstDate(d), min: k.getUTCHours() * 60 + k.getUTCMinutes(), sec: k.getUTCSeconds(), dow: k.getUTCDay() };
}

const dowOf = (ymd) => new Date(`${ymd}T00:00:00Z`).getUTCDay();
/** 미션을 시작한 날(since) 이후의 미션 요일인지 */
export const isWakeDay = (s, ymd) => !!s && s.enabled && (!s.since || ymd >= s.since) && s.days.includes(dowOf(ymd));

/**
 * 오늘 상태
 *  off: 꺼짐·설정 없음 / rest: 오늘은 쉬는 날 / done: 인증함
 *  early: 아직 이름 (목표 30분 전 전) / open: 지금 인증하면 성공 / late: 마감 지남 (지금 해도 지각)
 */
export function wakeStatus(s, todayLog, now = kstNow()) {
  if (todayLog) return 'done';
  if (!s || !s.enabled) return 'off';
  if (!s.days.includes(now.dow)) return 'rest';
  const goal = toMin(s.wakeTime);
  if (now.min < goal - EARLY_MIN) return 'early';
  if (now.min < goal + s.windowMin) return 'open';
  return 'late';
}

/** 마감(목표 + 인증 시간)보다 늦은 분 (서버와 같은 올림 계산) */
export function lateMinutes(s, now = kstNow()) {
  const over = now.min * 60 + now.sec - (toMin(s.wakeTime) + s.windowMin) * 60;
  return Math.max(0, Math.ceil(over / 60));
}

/** 제때(지각 0분) 일어난 날이 며칠째 이어지는지. 쉬는 날은 건너뛰고, 오늘 아직이면 어제부터 센다 */
export function wakeStreak(s, logs, today) {
  if (!s) return 0;
  const ok = new Set(logs.filter((l) => l.lateMin === 0).map((l) => l.day));
  let d = ok.has(today) ? today : addDays(today, -1);
  let n = 0;
  for (let i = 0; i < 120; i++, d = addDays(d, -1)) {
    if (s.since && d < s.since) break;
    if (!s.days.includes(dowOf(d))) continue;
    if (!ok.has(d)) break;
    n++;
  }
  return n;
}

/** 이번 달 기록: { goalDays, onTime, late, avg: 'HH:MM' | null } */
export function monthStats(s, logs, today) {
  const ym = today.slice(0, 7);
  const mine = logs.filter((l) => l.day.startsWith(ym));
  let goalDays = 0;
  for (let d = `${ym}-01`; d <= today; d = addDays(d, 1)) if (isWakeDay(s, d)) goalDays++;
  const mins = mine.map((l) => kstNow(new Date(l.wokeAt)).min);
  return {
    goalDays,
    onTime: mine.filter((l) => l.lateMin === 0).length,
    late: mine.filter((l) => l.lateMin > 0).length,
    avg: mins.length ? toHHMM(Math.round(mins.reduce((a, b) => a + b, 0) / mins.length)) : null,
  };
}

/** 암산 문제 하나: 두 자리 더하기·빼기·한 자리 곱하기 */
export function mathQuestion(rand = Math.random) {
  const r = (a, b) => a + Math.floor(rand() * (b - a + 1));
  const k = r(0, 2);
  if (k === 0) { const a = r(12, 89), b = r(12, 89); return { text: `${a} + ${b}`, answer: a + b }; }
  if (k === 1) { const a = r(40, 99), b = r(11, a - 5); return { text: `${a} − ${b}`, answer: a - b }; }
  const a = r(12, 29), b = r(3, 9); return { text: `${a} × ${b}`, answer: a * b };
}
