// ⏰ 기상 미션 규칙 (서버 supabase/migrations/023_기상_알람_여러_개.sql 과 같은 계산)
// 시각은 모두 한국 시간. 'HH:MM' 문자열과 "하루 중 몇 분째" 숫자로 다룬다.
// 알람은 여러 개(10개까지). 알람마다 따로 인증하고, 그날 켜진 알람을 전부 제때 풀어야 그날 성공.
import { addDays, kstDate } from '../lib/date';

export const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export const MAX_ALARMS = 10;
export const DEFAULT_WAKE = { label: '', wakeTime: '07:00', days: [1, 2, 3, 4, 5], windowMin: 10, method: 'math', level: 'normal', mathCount: 3, enabled: true, sound: 'system', soundName: '' };

/** 알람 소리: 'system' 휴대폰 기본 / 'app:이름' 우리끼리 전용(public/sounds, android res/raw) / 'uri:…' 휴대폰에서 고른 소리 */
export const APP_SOUNDS = [
  { id: 'app:siren', label: '🚨 사이렌' },
  { id: 'app:beep', label: '⏰ 삐삐삐' },
  { id: 'app:bell', label: '🔔 종소리' },
  { id: 'app:rising', label: '📈 점점 높아짐' },
  { id: 'app:morning', label: '🐓 아침 멜로디' },
];
export function soundText(a) {
  if (!a.sound || a.sound === 'system') return '📱 휴대폰 기본 알람';
  const app = APP_SOUNDS.find((s) => s.id === a.sound);
  if (app) return app.label;
  return `🎵 ${a.soundName || '휴대폰 소리'}`;
}

/** 요일 설명: 매일 / 평일 / 주말 / 월 수 금 */
export function daysText(days) {
  const s = [...days].sort().join('');
  if (s === '0123456') return '매일';
  if (s === '12345') return '평일';
  if (s === '06') return '주말';
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => DOW[d]).join(' ');
}

/** 인증 방법 */
export const METHODS = [
  { id: 'math', label: '🧮 암산' },
  { id: 'typing', label: '⌨️ 따라 쓰기' },
  { id: 'memory', label: '🟦 순서 기억' },
  { id: 'photo', label: '📸 사진' },
];
export const LEVELS = [['easy', '쉬움'], ['normal', '보통'], ['hard', '어려움']];
export const MATH_COUNTS = [3, 5, 10];
/** 순서 기억: 난이도별 몇 칸을 기억하나 */
export const MEMORY_LEN = { easy: 4, normal: 5, hard: 7 };

/** 방법·난이도 설명 한 줄 */
export function methodText(s) {
  const lv = Object.fromEntries(LEVELS)[s.level] || '보통';
  if (s.method === 'math') return `🧮 암산 ${s.mathCount}문제 · ${lv}`;
  if (s.method === 'typing') return `⌨️ 따라 쓰기 · ${lv}`;
  if (s.method === 'memory') return `🟦 순서 기억 ${MEMORY_LEN[s.level] || 5}칸 · ${lv}`;
  return '📸 사진';
}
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

/** 이 알람의 오늘 기록 */
export const alarmLog = (logs, a, day) => logs.find((l) => l.alarmId === a.id && l.day === day);

/** 마감이 지나도 이만큼(분)은 문제 화면을 계속 띄운다. 그 뒤에는 목록에서 "오늘 못 했어요" */
export const LATE_SHOW_MIN = 60;

/**
 * 지금 풀어야 할 알람 (인증 시간이거나, 마감 뒤 60분 안인데 아직 안 푼 것 중 가장 이른 것)
 * onlyOpen: true 면 늦은 알람은 빼고 "지금 풀면 성공"인 것만
 */
export function currentAlarm(alarms, logs, now = kstNow(), onlyOpen = false) {
  const due = alarms.filter((a) => {
    const st = wakeStatus(a, alarmLog(logs, a, now.day), now);
    return st === 'open' || (!onlyOpen && st === 'late' && lateMinutes(a, now) <= LATE_SHOW_MIN);
  });
  return due.sort((a, b) => a.wakeTime.localeCompare(b.wakeTime))[0] || null;
}

/** 다음에 울릴 알람: { alarm, day: 'YYYY-MM-DD', today: boolean } | null */
export function nextAlarm(alarms, logs, now = kstNow()) {
  for (let i = 0; i < 8; i++) {
    const day = addDays(now.day, i);
    const list = alarms
      .filter((a) => a.enabled && a.days.includes(dowOf(day)))
      .filter((a) => i > 0 || (toMin(a.wakeTime) + a.windowMin > now.min && !alarmLog(logs, a, day)))
      .sort((a, b) => a.wakeTime.localeCompare(b.wakeTime));
    if (list.length) return { alarm: list[0], day, today: i === 0 };
  }
  return null;
}

/**
 * 하루 결과
 *  null: 그날 켜진 알람이 없음(쉬는 날) / 'ok': 전부 제때 / 'late': 전부 했지만 늦은 게 있음
 *  'miss': 못 한 알람이 있음 (지난 날) / 'wait': 오늘, 아직 남은 알람이 있음
 */
export function dayResult(alarms, logs, day, today) {
  const goal = alarms.filter((a) => isWakeDay(a, day));
  const done = logs.filter((l) => l.day === day);
  if (!goal.length) return done.length ? (done.every((l) => l.lateMin === 0) ? 'ok' : 'late') : null;
  const mine = goal.map((a) => done.find((l) => l.alarmId === a.id));
  if (mine.some((l) => !l)) return day < today ? 'miss' : 'wait';
  return mine.every((l) => l.lateMin === 0) ? 'ok' : 'late';
}

/** 그날 켜진 알람을 전부 제때 푼 날이 며칠째 이어지는지. 쉬는 날은 건너뛰고, 오늘 아직이면 어제부터 센다 */
export function wakeStreak(alarms, logs, today) {
  if (!alarms.length) return 0;
  const first = alarms.reduce((m, a) => (a.since && a.since < m ? a.since : m), today);
  let n = 0;
  for (let i = 0, d = today; i < 120 && d >= first; i++, d = addDays(d, -1)) {
    const r = dayResult(alarms, logs, d, today);
    if (r === null || r === 'wait') continue;
    if (r !== 'ok') break;
    n++;
  }
  return n;
}

/** 이번 달 기록: { goalDays, onTime, avg: 'HH:MM' | null } (평균은 그날 가장 먼저 푼 시각) */
export function monthStats(alarms, logs, today) {
  const ym = today.slice(0, 7);
  let goalDays = 0, onTime = 0;
  for (let d = `${ym}-01`; d <= today; d = addDays(d, 1)) {
    const r = dayResult(alarms, logs, d, today);
    if (r === null || r === 'wait') continue;
    goalDays++;
    if (r === 'ok') onTime++;
  }
  const first = {};
  for (const l of logs) if (l.day.startsWith(ym) && (!first[l.day] || l.wokeAt < first[l.day])) first[l.day] = l.wokeAt;
  const mins = Object.values(first).map((t) => kstNow(new Date(t)).min);
  return { goalDays, onTime, avg: mins.length ? toHHMM(Math.round(mins.reduce((a, b) => a + b, 0) / mins.length)) : null };
}

/**
 * 암산 문제 하나
 *  쉬움: 한 자리 더하기·빼기 / 보통: 두 자리 더하기·빼기, 두 자리 × 한 자리
 *  어려움: 세 자리 더하기·빼기, 두 자리 × 한 자리 ± 두 자리
 */
export function mathQuestion(level = 'normal', rand = Math.random) {
  const r = (a, b) => a + Math.floor(rand() * (b - a + 1));
  const k = r(0, 2);
  if (level === 'easy') {
    if (k === 2) { const a = r(10, 18), b = r(2, 9); return { text: `${a} − ${b}`, answer: a - b }; }
    const a = r(2, 9), b = r(2, 9); return { text: `${a} + ${b}`, answer: a + b };
  }
  if (level === 'hard') {
    if (k === 0) { const a = r(123, 899), b = r(105, 899); return { text: `${a} + ${b}`, answer: a + b }; }
    if (k === 1) { const a = r(400, 999), b = r(111, a - 50); return { text: `${a} − ${b}`, answer: a - b }; }
    const a = r(12, 39), b = r(3, 9), c = r(11, 49), plus = rand() < 0.5;
    return { text: `${a} × ${b} ${plus ? '+' : '−'} ${c}`, answer: a * b + (plus ? c : -c) };
  }
  if (k === 0) { const a = r(12, 89), b = r(12, 89); return { text: `${a} + ${b}`, answer: a + b }; }
  if (k === 1) { const a = r(40, 99), b = r(11, a - 5); return { text: `${a} − ${b}`, answer: a - b }; }
  const a = r(12, 29), b = r(3, 9); return { text: `${a} × ${b}`, answer: a * b };
}

/**
 * 따라 쓰기 명언 (쉬움: 짧은 속담·명언 / 보통: 한 줄 / 어려움: 긴 문장)
 * 문장부호는 빼고 띄어쓰기만 맞추면 되게 했다 (아침에 쉼표·마침표까지 맞추긴 힘드니까)
 */
const QUOTES = {
  easy: [
    { text: '시작이 반이다', by: '속담' },
    { text: '티끌 모아 태산', by: '속담' },
    { text: '천 리 길도 한 걸음부터', by: '속담' },
    { text: '아는 것이 힘이다', by: '프랜시스 베이컨' },
    { text: '시간은 금이다', by: '속담' },
    { text: '뜻이 있는 곳에 길이 있다', by: '속담' },
    { text: '일찍 일어나는 새가 벌레를 잡는다', by: '서양 속담' },
    { text: '고생 끝에 낙이 온다', by: '속담' },
    { text: '지금이 바로 그때다', by: '속담' },
    { text: '나는 생각한다 고로 존재한다', by: '데카르트' },
  ],
  normal: [
    { text: '오늘 할 수 있는 일을 내일로 미루지 마라', by: '벤저민 프랭클린' },
    { text: '천재는 1퍼센트의 영감과 99퍼센트의 노력으로 이루어진다', by: '토머스 에디슨' },
    { text: '행동은 모든 성공의 기초가 되는 열쇠다', by: '파블로 피카소' },
    { text: '실패는 성공을 위한 수업료일 뿐이다', by: '속담' },
    { text: '할 수 있다고 믿든 할 수 없다고 믿든 당신 말이 옳다', by: '헨리 포드' },
    { text: '배움에는 왕도가 없다', by: '유클리드' },
    { text: '작은 기회로부터 종종 위대한 업적이 시작된다', by: '데모스테네스' },
    { text: '늦었다고 생각할 때가 가장 빠른 때다', by: '속담' },
    { text: '꿈을 꿀 수 있다면 그 꿈을 이룰 수도 있다', by: '월트 디즈니' },
  ],
  hard: [
    { text: '일찍 자고 일찍 일어나는 것은 사람을 건강하고 부유하고 현명하게 만든다', by: '벤저민 프랭클린' },
    { text: '우리가 반복적으로 하는 행동이 바로 우리 자신이다 그러므로 탁월함은 행동이 아니라 습관이다', by: '아리스토텔레스' },
    { text: '인생에서 가장 큰 영광은 넘어지지 않는 것이 아니라 넘어질 때마다 일어서는 것이다', by: '넬슨 만델라' },
    { text: '성공은 최종적인 것이 아니며 실패는 치명적인 것이 아니다 중요한 것은 계속하려는 용기다', by: '윈스턴 처칠' },
    { text: '내일 죽을 것처럼 살고 영원히 살 것처럼 배워라', by: '마하트마 간디' },
    { text: '봄에 씨를 뿌리지 않으면 가을에 거둘 것이 없고 젊어서 배우지 않으면 늙어서 아는 것이 없다', by: '명심보감' },
    { text: '나는 천천히 가는 사람이다 그러나 결코 뒤로 가지는 않는다', by: '에이브러햄 링컨' },
  ],
};
export function typingSentence(level = 'normal', not = '', rand = Math.random) {
  const list = (QUOTES[level] || QUOTES.normal).filter((x) => x.text !== not);
  return list[Math.floor(rand() * list.length)];
}

/** 순서 기억: 3x3 칸(0~8)에서 랜덤 순서 + 칸마다 랜덤 색. 같은 칸이 바로 이어지지는 않는다 */
const COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#4dabf7', '#9775fa', '#f783ac', '#38d9a9'];
export function memorySequence(level = 'normal', rand = Math.random) {
  const n = MEMORY_LEN[level] || 5;
  const seq = [];
  while (seq.length < n) {
    const cell = Math.floor(rand() * 9);
    if (cell === seq[seq.length - 1]?.cell) continue;
    seq.push({ cell, color: COLORS[Math.floor(rand() * COLORS.length)] });
  }
  return seq;
}
