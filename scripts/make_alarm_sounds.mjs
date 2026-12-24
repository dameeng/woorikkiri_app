// ⏰ 우리끼리 전용 알람 소리 만들기 (직접 합성해서 저작권 걱정 없음)
//   node scripts/make_alarm_sounds.mjs
// 결과: public/sounds/alarm_*.wav (웹에서 미리 듣기)
//       android/app/src/main/res/raw/alarm_*.wav (앱 알람이 실제로 울릴 때)
// 파일은 처음과 끝이 이어지게 만들어서 반복 재생해도 끊기지 않는다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RATE = 22050;
const TAU = Math.PI * 2;

/** 길이 sec 의 빈 소리 */
const blank = (sec) => new Float32Array(Math.round(sec * RATE));

/** 소리 조각 넣기: 시작 t(초), 길이 len(초), fn(시간, 위상정보) → -1~1 */
function add(buf, t, len, fn, gain = 1) {
  const s0 = Math.round(t * RATE);
  const n = Math.round(len * RATE);
  const fade = Math.min(Math.round(0.006 * RATE), n >> 2); // 딸깍 소리 막기
  for (let i = 0; i < n && s0 + i < buf.length; i++) {
    let env = 1;
    if (i < fade) env = i / fade;
    else if (i > n - fade) env = (n - i) / fade;
    buf[s0 + i] += fn(i / RATE) * env * gain;
  }
}

/** 부드럽게 꽉 찬 소리 (너무 크면 살짝 눌러 줌) */
const soft = (x) => Math.tanh(x * 1.6) / Math.tanh(1.6);

function toWav(buf) {
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  const scale = peak > 0 ? 0.92 / peak : 1;
  const data = Buffer.alloc(buf.length * 2);
  buf.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * scale)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const sounds = {};

// 🚨 사이렌: 600Hz ↔ 1400Hz 를 오르내림 (한 바퀴 2초, 두 바퀴)
{
  const len = 4, b = blank(len);
  let ph = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    const f = 1000 - 400 * Math.cos((TAU * t) / 2);
    ph += (TAU * f) / RATE;
    b[i] = soft(Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.2 * Math.sin(3 * ph));
  }
  sounds.alarm_siren = b;
}

// ⏰ 삐삐삐: 짧은 전자음 4번 + 쉼, 세 번째 묶음은 더 빠르게
{
  const b = blank(2.4);
  const beep = (t, len) => add(b, t, len, (x) => soft(Math.sign(Math.sin(TAU * 2000 * x)) * 0.6 + Math.sin(TAU * 4000 * x) * 0.2));
  let t = 0;
  for (let g = 0; g < 3; g++) {
    const on = g < 2 ? 0.09 : 0.06, off = g < 2 ? 0.07 : 0.045;
    for (let k = 0; k < 4; k++) { beep(t, on); t += on + off; }
    t += g < 2 ? 0.2 : 0.15;
  }
  sounds.alarm_beep = b;
}

// 🔔 종소리: 땡 땡 땡 (종 소리 배음 + 천천히 줄어듦)
{
  const b = blank(3);
  const bell = (t, f) => add(b, t, 1.4, (x) => {
    const partials = [[1, 1, 1.6], [2.76, 0.5, 2.6], [5.4, 0.28, 4], [8.93, 0.15, 6]];
    let v = 0;
    for (const [m, a, d] of partials) v += a * Math.sin(TAU * f * m * x) * Math.exp(-d * x);
    return v * (1 - Math.exp(-x * 400));
  });
  bell(0, 880); bell(0.45, 880); bell(0.9, 1046.5); bell(1.6, 880);
  sounds.alarm_bell = b;
}

// 📈 점점 높아지는 소리: 400Hz → 1800Hz 로 3초 동안 올라감 + 떨림
{
  const len = 3, b = blank(len);
  let ph = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / RATE;
    const f = 400 * Math.pow(4.5, t / len);
    ph += (TAU * f) / RATE;
    const trem = 0.65 + 0.35 * Math.sin(TAU * 8 * t);
    const fadeEnd = Math.min(1, (len - t) / 0.05, t / 0.02);
    b[i] = soft(Math.sin(ph) + 0.3 * Math.sin(3 * ph)) * trem * fadeEnd;
  }
  sounds.alarm_rising = b;
}

// 🐓 아침 멜로디: 도 미 솔 도 · 솔 미 · 레 파 라 레 · 라 파 (직접 만든 짧은 반복)
{
  const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25, 587.33, 698.46, 880, 1174.66, 880, 698.46];
  const step = 0.2, b = blank(notes.length * step + 0.3);
  notes.forEach((f, i) => add(b, i * step, 0.45, (x) => {
    const tri = (2 / Math.PI) * Math.asin(Math.sin(TAU * f * x));
    return (tri + 0.3 * Math.sin(TAU * 2 * f * x)) * Math.exp(-5 * x);
  }, 0.9));
  sounds.alarm_morning = b;
}

const outs = ['public/sounds', 'android/app/src/main/res/raw'];
for (const dir of outs) {
  mkdirSync(dir, { recursive: true });
  for (const [name, buf] of Object.entries(sounds)) writeFileSync(join(dir, `${name}.wav`), toWav(buf));
}
console.log(Object.keys(sounds).map((k) => `${k} ${(sounds[k].length / RATE).toFixed(1)}s`).join('\n'));
