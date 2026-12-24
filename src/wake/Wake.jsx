// =====================================================================
// ⏰ 기상 미션 (나만 쓰는 작은 앱, 박스 줄 두 번째 칸)
//   - WakeAppIcon: 박스 겉에 다음 알람 시각과 🔥연속 일수, 지금 풀 알람이 있으면 빨간 점
//   - WakeScreen: 알람 목록(스위치로 켜고 끄기) · 알람 추가·수정 · 기록
//     인증할 시간이 되면 그 알람의 문제만 꽉 차게 나온다
//   - 인증 방법: 🧮 암산(난이도·문제 수) / ⌨️ 따라 쓰기(난이도) / 🟦 3x3 순서 기억(난이도) / 📸 사진
// 인증 시각은 서버가 한국 시간으로 잰다 (supabase/migrations/021~023)
// 사진은 일어났는지 확인하는 데만 쓰고 어디에도 저장하지 않는다.
// =====================================================================
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { addDays } from '../lib/date';
import { pushSupport, currentSubscription, enablePush } from '../lib/push';
import {
  isNativeApp, syncNativeAlarms, nativeAlarmStatus, touchNativeAlarm, holdNativeAlarm, stopNativeAlarm,
  requestNativeNotifications, openNativeSettings, onNativeAlarm, pickNativeSound, previewSound, stopSoundPreview,
} from '../lib/nativeAlarm';
import {
  DOW, DEFAULT_WAKE, EARLY_MIN, MAX_ALARMS, METHODS, LEVELS, MATH_COUNTS, MEMORY_LEN, APP_SOUNDS, methodText, daysText, soundText,
  kstNow, wakeStatus, lateMinutes, wakeStreak, monthStats, dayResult, alarmLog, currentAlarm, nextAlarm, toMin, toHHMM,
  mathQuestion, typingSentence, memorySequence,
} from './rules';

const hhmm = (iso) => toHHMM(kstNow(new Date(iso)).min);

/** 1초(또는 주어진 간격)마다 바뀌는 한국 시간 */
function useKstNow(ms = 1000) {
  const [now, setNow] = useState(kstNow);
  useEffect(() => {
    const t = setInterval(() => setNow(kstNow()), ms);
    const wake = () => setNow(kstNow());
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', wake); };
  }, [ms]);
  return now;
}

/** 박스 줄의 ⏰ 기상 박스 */
export function WakeAppIcon() {
  const now = useKstNow(30000);
  const [mine, setMine] = useState(null);
  useEffect(() => {
    api.wakeMine().then((m) => { setMine(m); syncNativeAlarms(m.alarms, m.logs); }).catch(() => {});
  }, [now.day]);

  const alarms = mine?.alarms || [];
  const logs = mine?.logs || [];
  const next = nextAlarm(alarms, logs, now);
  const due = currentAlarm(alarms, logs, now);
  const streak = wakeStreak(alarms.filter((a) => a.enabled), logs, now.day);
  const shown = due || next?.alarm;
  return (
    <span className="dock-date" aria-label={`기상 미션${shown ? ` ${shown.wakeTime}` : ''}${due ? ', 지금 인증할 시간' : ''}`}>
      {shown ? (
        <>
          <b className="dock-time">{shown.wakeTime}</b>
          <small>{streak ? `🔥${streak}` : '기상'}</small>
        </>
      ) : <b>⏰</b>}
      {due && <i className="dock-dot" />}
    </span>
  );
}

/** 이 기기 알림이 꺼져 있으면 켜기 버튼 ("인증 시간 지났어요" 알림은 푸시로 온다) */
function PushHint({ user }) {
  const [state, setState] = useState(null); // null: 확인 중, 'on', 'off', 'no'
  const [error, setError] = useState('');
  useEffect(() => {
    const sup = pushSupport();
    if (sup === 'mock') { setState('on'); return; }
    if (sup !== 'ok') { setState('no'); return; }
    currentSubscription().then((x) => setState(x ? 'on' : 'off')).catch(() => setState('off'));
  }, []);
  if (state === 'on' || state === null || state === 'no') return null;
  const on = async () => {
    setError('');
    try { await enablePush(user.id); setState('on'); } catch (e) { setError(e.message); }
  };
  return (
    <section className="card wake-push">
      <p><b>🔔 이 기기 알림이 꺼져 있어요</b><br /><span className="muted small">켜 두면 인증 마감이 지났을 때 알림이 와요.</span></p>
      <button className="btn primary small" onClick={on}>알림 켜기</button>
      {error && <div className="error">{error}</div>}
    </section>
  );
}

export function WakeScreen({ user, onBack }) {
  const now = useKstNow();
  const [mine, setMine] = useState(null);
  const [editing, setEditing] = useState(null); // null: 목록 / {}: 새 알람 / 알람: 수정
  const [error, setError] = useState('');

  const [perm, setPerm] = useState(null); // 앱에서만: 알람 권한 상태
  const load = () => api.wakeMine().then(async (m) => {
    setMine(m);
    const st = await syncNativeAlarms(m.alarms, m.logs);
    if (st) setPerm(st);
  }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  // 설정 화면에서 권한을 켜고 돌아오면 다시 확인
  useEffect(() => {
    if (!isNativeApp()) return undefined;
    const back = () => { if (document.visibilityState === 'visible') nativeAlarmStatus().then((s) => s && setPerm(s)); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  const alarms = mine?.alarms || [];
  const logs = mine?.logs || [];
  const due = mine && !editing ? currentAlarm(alarms, logs, now) : null;

  // 앱 알람이 울리는데 풀 알람이 없으면(이미 인증함·지운 알람) 그냥 끈다
  const noDue = !!mine && !due;
  useEffect(() => {
    if (!noDue) return;
    nativeAlarmStatus().then((s) => { if (s?.ringing) stopNativeAlarm(); });
  }, [noDue]);

  // 인증할 시간이면 그 알람의 문제만 꽉 차게 (목록·기록은 다 푼 뒤에)
  if (due) return <MissionOnly key={due.id} a={due} now={now} onDone={load} onBack={onBack} />;

  const first = mine && !alarms.length;
  const edit = editing || (first ? {} : null);
  const toggle = async (a) => {
    setError('');
    setMine({ ...mine, alarms: alarms.map((x) => (x.id === a.id ? { ...x, enabled: !a.enabled } : x)) });
    try { await api.setWakeAlarmEnabled(a.id, !a.enabled); } catch (e) { setError(e.message); }
    load();
  };

  return (
    <div className="page wake">
      <header className="topbar">
        <button className="link back-link" onClick={edit && !first ? () => setEditing(null) : onBack}>‹ {edit && !first ? '목록' : '돌아가기'}</button>
        <h2>{edit ? (edit.id ? '알람 수정' : first ? '⏰ 기상 미션' : '새 알람') : '⏰ 기상 미션'}</h2>
        <span />
      </header>
      {error && <div className="error">{error}</div>}
      {!mine && !error && <div className="center-screen muted">불러오는 중…</div>}

      {mine && edit && (
        <AlarmEditor
          key={edit.id || 'new'} first={first} initial={{ ...DEFAULT_WAKE, ...edit }}
          onSaved={() => { setEditing(null); load(); }}
          onDeleted={() => { setEditing(null); load(); }}
        />
      )}

      {mine && !edit && (
        <>
          {perm ? <AlarmPermission perm={perm} onChange={setPerm} /> : <PushHint user={user} />}
          <WakeRecord alarms={alarms.filter((a) => a.enabled)} logs={logs} today={now.day} />
          <section className="wake-alarms">
            {alarms.map((a) => (
              <AlarmRow key={a.id} a={a} log={alarmLog(logs, a, now.day)} now={now} onOpen={() => setEditing(a)} onToggle={() => toggle(a)} />
            ))}
            {alarms.length < MAX_ALARMS
              ? <button className="wake-add" onClick={() => setEditing({ ...DEFAULT_WAKE, wakeTime: nextFreeTime(alarms) })}>+ 알람 추가</button>
              : <p className="muted small center">알람은 {MAX_ALARMS}개까지 만들 수 있어요</p>}
          </section>
          <p className="muted small wake-tip">
            {isNativeApp()
              ? '🔊 켜진 알람은 이 휴대폰에서 알람 음량으로 울려요. 화면을 만지면 조용해지고, 10초 동안 안 만지면 다시 울려요. 미션을 다 풀어야 꺼져요.'
              : '💡 휴대폰 기본 알람도 같은 시간에 맞춰 두세요. 웹앱은 꺼져 있을 때 소리를 낼 수 없어요. 안드로이드 앱(APK)을 깔면 진짜 알람이 울려요.'}
          </p>
        </>
      )}
    </div>
  );
}

/** 새 알람 기본 시간: 마지막 알람 30분 뒤 (없으면 07:00) */
function nextFreeTime(alarms) {
  if (!alarms.length) return DEFAULT_WAKE.wakeTime;
  const last = Math.max(...alarms.map((a) => toMin(a.wakeTime)));
  return toHHMM(Math.min(last + 30, 22 * 60 + 30));
}

/** 목록의 알람 한 줄: 시간 · 요일·방법 · 오늘 상태 · 켜기 스위치 */
function AlarmRow({ a, log, now, onOpen, onToggle }) {
  const st = wakeStatus(a, log, now);
  const today = {
    done: log && (log.lateMin ? `오늘 ${hhmm(log.wokeAt)} 인증 (지각 ${log.lateMin}분)` : `오늘 ☀️ ${hhmm(log.wokeAt)} 인증`),
    early: `${toHHMM(toMin(a.wakeTime) - EARLY_MIN)}부터 인증 가능`,
    rest: '오늘은 쉬는 날',
    late: '오늘은 못 했어요',
  }[st];
  return (
    <div className={`wake-alarm ${a.enabled ? '' : 'off'}`}>
      <button className="wake-alarm-main" onClick={onOpen} aria-label={`${a.wakeTime} 알람 수정`}>
        <span className="wake-alarm-time">{a.wakeTime}</span>
        <span className="wake-alarm-desc">
          {a.label && <b>{a.label} · </b>}{daysText(a.days)} · {methodText(a)}{a.sound && a.sound !== 'system' && <> · {soundText(a)}</>}
          {a.enabled && today && <><br /><span className={st === 'done' && !log.lateMin ? 'ok' : st === 'late' ? 'bad' : ''}>{today}</span></>}
        </span>
      </button>
      <label className="wake-toggle" aria-label={`${a.wakeTime} 알람 ${a.enabled ? '끄기' : '켜기'}`}>
        <input type="checkbox" checked={a.enabled} onChange={onToggle} />
        <span />
      </label>
    </div>
  );
}

/** 앱에서만: 알람이 제대로 울리려면 필요한 권한. 다 켜져 있으면 안 보인다 */
function AlarmPermission({ perm, onChange }) {
  const items = [
    !perm.notifications && { key: 'n', text: '알림 권한', help: '알람 화면을 띄우려면 필요해요', go: async () => { const s = await requestNativeNotifications(); if (s) onChange(s); if (!s?.notifications) openNativeSettings('app'); } },
    !perm.fullScreen && { key: 'f', text: '전체 화면 알림', help: '잠금 화면 위로 미션 화면을 띄워요', go: () => openNativeSettings('fullscreen') },
    !perm.exact && { key: 'e', text: '알람 및 리마인더', help: '정확한 시각에 울리게 해요', go: () => openNativeSettings('exact') },
  ].filter(Boolean);
  if (!items.length) return null;
  return (
    <section className="card wake-push">
      <p><b>🔔 알람이 울리려면 권한을 켜 주세요</b></p>
      {items.map((x) => (
        <div key={x.key} className="wake-perm">
          <span><b>{x.text}</b><br /><span className="muted small">{x.help}</span></span>
          <button className="btn primary small" onClick={x.go}>켜기</button>
        </div>
      ))}
    </section>
  );
}

/**
 * 인증 시간: 그 알람의 문제 화면만. 위에는 남은 시간 한 줄
 * 앱에서 알람이 울리는 중이면: 화면을 만질 때마다 소리를 끄고(10초 뒤 다시), 나가기 버튼은 숨긴다
 */
function MissionOnly({ a, now, onDone, onBack }) {
  const st = wakeStatus(a, null, now);
  const left = (toMin(a.wakeTime) + a.windowMin) * 60 - (now.min * 60 + now.sec);
  const [ringing, setRinging] = useState(false);
  useEffect(() => {
    nativeAlarmStatus().then((s) => setRinging(!!s?.ringing));
    const off1 = onNativeAlarm('ringing', () => setRinging(true));
    const off2 = onNativeAlarm('stopped', () => setRinging(false));
    return () => { off1(); off2(); };
  }, []);
  const touch = ringing ? touchNativeAlarm : undefined;
  return (
    <div className="wake-focus" onPointerDownCapture={touch} onKeyDownCapture={touch} onInputCapture={touch}>
      <div className={`wake-focus-top ${st}`}>
        {a.wakeTime} {a.label || '알람'} ·{' '}
        {st === 'open'
          ? <>⏳ {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} 안에 풀면 성공</>
          : <>⚠️ {lateMinutes(a, now)}분 늦었어요 · 지금이라도 풀어요</>}
      </div>
      {ringing && <p className="muted small center">🔊 화면을 만지면 조용해져요 · 10초 동안 안 만지면 다시 울려요</p>}
      <div className="wake-focus-body">
        <CheckIn a={a} onDone={onDone} />
      </div>
      {!ringing && <button className="link small wake-focus-out" onClick={onBack}>나가기</button>}
    </div>
  );
}

/** 인증: 알람에 정한 방법으로. 다 풀면 서버에 기록 */
function CheckIn({ a, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true); setError('');
    stopNativeAlarm(); // 다 풀었으면 일어난 것: 기록이 실패해도(인터넷 등) 알람은 끈다
    try {
      await api.wakeCheckin(a.id, a.method);
      onDone();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  const props = { level: a.level, busy, onSolved: submit };
  return (
    <div className="wake-check">
      {a.method === 'math' && <MathMission {...props} count={a.mathCount} />}
      {a.method === 'typing' && <TypingMission {...props} />}
      {a.method === 'memory' && <MemoryMission {...props} />}
      {a.method === 'photo' && <PhotoMission {...props} />}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

/** 🧮 암산: 난이도별 문제를 count 개. 틀리면 새 문제 (맞힌 개수는 그대로) */
function MathMission({ level, count, busy, onSolved }) {
  const [q, setQ] = useState(() => mathQuestion(level));
  const [solved, setSolved] = useState(0);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const check = (e) => {
    e.preventDefault();
    if (answer.trim() === '') { setError('답을 적어 주세요'); return; }
    if (Number(answer) !== q.answer) {
      setError(`틀렸어요 (${q.text} = ${q.answer}). 새 문제로 다시!`);
      setQ(mathQuestion(level)); setAnswer('');
      return;
    }
    setError(''); setAnswer('');
    if (solved + 1 >= count) { setSolved(count); onSolved(); return; }
    setSolved(solved + 1); setQ(mathQuestion(level));
  };
  return (
    <form onSubmit={check} className="wake-math">
      <div className="wake-q">{q.text} = ?</div>
      <input inputMode="numeric" pattern="-?[0-9]*" value={answer} autoFocus onChange={(e) => { setAnswer(e.target.value); setError(''); }} placeholder="답" />
      <button className="btn primary big full" disabled={busy}>{busy ? '인증 중…' : `확인 (${Math.min(solved + 1, count)}/${count})`}</button>
      {error && <div className="error">{error}</div>}
    </form>
  );
}

/** ⌨️ 따라 쓰기: 명언을 똑같이 입력. 붙여넣기 막음, 틀리면 틀린 곳부터 알려 줌 (띄어쓰기 여러 칸은 한 칸으로 봄) */
function TypingMission({ level, busy, onSolved }) {
  const [quote, setQuote] = useState(() => typingSentence(level));
  const target = quote.text;
  const [raw, setRaw] = useState('');
  const text = raw.replace(/\s+/g, ' ');
  const [error, setError] = useState('');
  const block = (e) => { e.preventDefault(); setError('붙여넣기는 안 돼요. 직접 쳐 주세요'); };
  // 맞게 친 앞부분 길이
  let ok = 0;
  while (ok < text.length && ok < target.length && text[ok] === target[ok]) ok++;
  const check = (e) => {
    e.preventDefault();
    if (text.trim() === target) { onSolved(); return; }
    setError(ok < target.length ? `${ok + 1}번째 글자부터 달라요. 다시 확인해 주세요` : '문장이 더 길어요. 똑같이 맞춰 주세요');
  };
  return (
    <form onSubmit={check} className="wake-math">
      <div className="wake-sentence" aria-label={target}>
        <span className="ok">{target.slice(0, ok)}</span>{target.slice(ok)}
        <small>— {quote.by}</small>
      </div>
      <textarea
        value={raw} rows={2} autoFocus autoComplete="off" autoCorrect="off" spellCheck={false}
        onPaste={block} onDrop={block}
        onChange={(e) => { setRaw(e.target.value); setError(''); }}
        placeholder="위 문장을 똑같이 쳐 주세요"
      />
      <button className="btn primary big full" disabled={busy}>{busy ? '인증 중…' : '확인'}</button>
      <button type="button" className="link small" onClick={() => { setQuote(typingSentence(level, target)); setRaw(''); setError(''); }}>다른 명언</button>
      {error && <div className="error">{error}</div>}
    </form>
  );
}

/** 🟦 순서 기억: 3x3 칸에 색이 순서대로 켜지면, 같은 순서로 칸을 누른다. 틀리면 새 순서 */
function MemoryMission({ level, busy, onSolved }) {
  const [seq, setSeq] = useState(() => memorySequence(level));
  const [phase, setPhase] = useState('ready'); // ready → show → input → (wrong → ready)
  const [lit, setLit] = useState(null); // 지금 켜진 { cell, color }
  const [pos, setPos] = useState(0);
  const [msg, setMsg] = useState('');
  const timers = useRef([]);
  useEffect(() => () => { timers.current.forEach(clearTimeout); if (phaseRef.current === 'show') holdNativeAlarm(false); }, []);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const play = (order) => {
    setPhase('show'); setPos(0); setMsg('');
    timers.current.forEach(clearTimeout);
    timers.current = [];
    holdNativeAlarm(true); // 앱 알람: 색을 보여 주는 동안은 터치가 없어도 다시 울리지 않게
    const ON = 650, OFF = 250;
    order.forEach((step, i) => {
      timers.current.push(setTimeout(() => setLit(step), 500 + i * (ON + OFF)));
      timers.current.push(setTimeout(() => setLit(null), 500 + i * (ON + OFF) + ON));
    });
    timers.current.push(setTimeout(() => { setPhase('input'); holdNativeAlarm(false); }, 500 + order.length * (ON + OFF)));
  };

  const tap = (cell) => {
    if (phase !== 'input' || busy) return;
    if (seq[pos].cell !== cell) {
      setLit({ cell, color: '#868e96', wrong: true });
      setPhase('wrong');
      setMsg(`틀렸어요 (${pos + 1}번째). 새 순서로 다시!`);
      timers.current.push(setTimeout(() => { setLit(null); setSeq(memorySequence(level)); setPhase('ready'); }, 900));
      return;
    }
    setLit(seq[pos]);
    timers.current.push(setTimeout(() => setLit(null), 200));
    if (pos + 1 >= seq.length) { setPhase('done'); setMsg('성공!'); onSolved(); return; }
    setPos(pos + 1);
  };

  return (
    <div className="wake-math">
      <p className="small">
        {phase === 'ready' && `${seq.length}칸이 순서대로 켜져요. 잘 보고 같은 순서로 누르세요`}
        {phase === 'show' && '👀 잘 보세요…'}
        {phase === 'input' && `이제 눌러요 (${pos}/${seq.length})`}
        {(phase === 'wrong' || phase === 'done') && msg}
      </p>
      <div className={`wake-grid ${phase}`}>
        {Array.from({ length: 9 }, (_, i) => (
          <button
            key={i} type="button" className="wake-cell" aria-label={`${i + 1}번 칸`}
            style={lit?.cell === i ? { background: lit.color } : undefined}
            onClick={() => tap(i)}
          />
        ))}
      </div>
      {phase === 'ready' && <button className="btn primary big full" onClick={() => play(seq)}>▶ 시작</button>}
      {busy && <p className="muted small">인증 중…</p>}
    </div>
  );
}

/** 📸 사진: 앱에서 바로 찍기 (저장 안 함) */
function PhotoMission({ busy, onSolved }) {
  const [photo, setPhoto] = useState(null);
  const fileRef = useRef(null);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  return (
    <>
      <input
        ref={fileRef} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhoto(URL.createObjectURL(f)); e.target.value = ''; }}
      />
      {photo ? (
        <>
          <img className="wake-photo" src={photo} alt="찍은 사진" />
          <button className="btn primary big full" disabled={busy} onClick={onSolved}>{busy ? '인증 중…' : '☀️ 일어났어요! 인증하기'}</button>
          <button className="link small" onClick={() => fileRef.current?.click()}>다시 찍기</button>
        </>
      ) : (
        <button className="btn primary big full" onClick={() => fileRef.current?.click()}>📸 세면대·창밖 사진 찍기</button>
      )}
      <p className="muted small">침대에서 일어나 걸어가서 찍어요. 사진은 저장되지 않아요.</p>
    </>
  );
}


/** 기록: 연속·평균·이번 달 + 달력 (그날 켜진 알람을 전부 제때 풀면 성공) */
function WakeRecord({ alarms, logs, today }) {
  const streak = wakeStreak(alarms, logs, today);
  const m = monthStats(alarms, logs, today);
  const ym = today.slice(0, 7);
  const first = `${ym}-01`;
  const pad = new Date(`${first}T00:00:00Z`).getUTCDay();
  const days = [];
  for (let d = first; d.startsWith(ym); d = addDays(d, 1)) days.push(d);

  return (
    <section className="card">
      <div className="wake-stats">
        <div><b>🔥 {streak}일</b><span>연속 성공</span></div>
        <div><b>{m.avg || '—'}</b><span>평균 기상</span></div>
        <div><b>{m.onTime}/{m.goalDays}</b><span>이번 달 성공</span></div>
      </div>
      <div className="wake-cal">
        {DOW.map((d) => <span key={d} className="muted small">{d}</span>)}
        {Array.from({ length: pad }, (_, i) => <span key={`p${i}`} />)}
        {days.map((d) => {
          const r = d <= today ? dayResult(alarms, logs, d, today) : null;
          const done = logs.filter((l) => l.day === d).sort((x, y) => x.wokeAt.localeCompare(y.wokeAt));
          const cls = r === 'ok' ? 'ok' : r === 'late' ? 'late' : r === 'miss' ? 'miss' : '';
          return (
            <span key={d} className={`wake-day ${cls} ${d === today ? 'today' : ''}`}
              title={done.map((l) => `${l.goal} 알람 → ${hhmm(l.wokeAt)}${l.lateMin ? ` (지각 ${l.lateMin}분)` : ''}`).join('\n')}>
              {Number(d.slice(8))}
            </span>
          );
        })}
      </div>
      <p className="muted small">초록 = 그날 알람 전부 제때 · 노랑 = 늦은 알람 있음 · 빨강 = 못 푼 알람 있음</p>
    </section>
  );
}

/** 알람 소리: 휴대폰 기본 · 우리끼리 전용 5개 · (앱에서) 휴대폰 소리 고르기 + 미리 듣기 */
function SoundPicker({ f, set, setF }) {
  const native = isNativeApp();
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => stopSoundPreview(), []);
  const choose = (sound) => { setF((p) => ({ ...p, sound, soundName: '' })); play(sound); };
  const play = (sound) => {
    const ok = previewSound(sound);
    setPlaying(ok);
    if (ok) setTimeout(() => setPlaying(false), 4000);
  };
  const stop = () => { stopSoundPreview(); setPlaying(false); };
  const pickPhone = async () => {
    stop();
    const r = await pickNativeSound(f.sound);
    if (r) setF((p) => ({ ...p, sound: r.sound, soundName: r.name || '' }));
  };
  const isPhone = f.sound?.startsWith('uri:');
  const canPreview = native || f.sound?.startsWith('app:');
  return (
    <div className="wake-field">소리
      <div className="wake-chips">
        <button type="button" className={`chip ${f.sound === 'system' ? 'on' : ''}`} onClick={() => choose('system')}>📱 휴대폰 기본</button>
        {APP_SOUNDS.map((s) => (
          <button key={s.id} type="button" className={`chip ${f.sound === s.id ? 'on' : ''}`} onClick={() => choose(s.id)}>{s.label}</button>
        ))}
        {native && (
          <button type="button" className={`chip ${isPhone ? 'on' : ''}`} onClick={pickPhone}>
            🎵 {isPhone ? (f.soundName || '휴대폰 소리') : '휴대폰 소리 고르기…'}
          </button>
        )}
        {!native && isPhone && <span className="chip on">🎵 {f.soundName || '휴대폰 소리'}</span>}
      </div>
      <span className="muted small wake-sound-row">
        {canPreview
          ? <button type="button" className="link small" onClick={playing ? stop : () => play(f.sound)}>{playing ? '■ 멈추기' : '▶ 미리 듣기'}</button>
          : <span>휴대폰 기본 알람 소리로 울려요</span>}
        {!native && <span> · 휴대폰 소리 고르기는 안드로이드 앱에서 돼요</span>}
      </span>
    </div>
  );
}

/** 알람 추가·수정: 시간·요일·인증 시간·방법·난이도·소리·이름 */
function AlarmEditor({ first, initial, onSaved, onDeleted }) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [trying, setTrying] = useState(false);
  const set = (k, v) => { setF((p) => ({ ...p, [k]: v })); setTrying(false); };
  const toggleDay = (d) => { setF((p) => ({ ...p, days: p.days.includes(d) ? p.days.filter((x) => x !== d) : [...p.days, d].sort() })); setTrying(false); };

  const save = async () => {
    if (!f.days.length) { setError('요일을 하루 이상 골라 주세요'); return; }
    if (f.wakeTime >= '23:00') { setError('기상 시간은 23시 전으로 정해 주세요'); return; }
    setBusy(true); setError('');
    try { await api.saveWakeAlarm(f); onSaved(); } catch (e) { setError(e.message); setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`${f.wakeTime} 알람을 지울까요? 지난 기록은 남아요.`)) return;
    setBusy(true); setError('');
    try { await api.deleteWakeAlarm(f.id); onDeleted(); } catch (e) { setError(e.message); setBusy(false); }
  };
  const levelHelp = {
    math: { easy: '7 + 8 같은 한 자리', normal: '47 + 38, 23 × 6 같은 두 자리', hard: '486 + 357, 27 × 8 − 31 같은 세 자리·섞인 식' },
    typing: { easy: '"시작이 반이다" 같은 짧은 명언·속담', normal: '한 줄 명언', hard: '두 줄 가까운 긴 명언' },
    memory: { easy: `${MEMORY_LEN.easy}칸 순서`, normal: `${MEMORY_LEN.normal}칸 순서`, hard: `${MEMORY_LEN.hard}칸 순서` },
  }[f.method];

  return (
    <section className="card wake-settings">
      {first && <p className="wake-intro">아침에 일어나서 <b>암산 · 따라 쓰기 · 순서 기억 · 사진</b> 중 하나로 인증하는 미션이에요. 알람은 {MAX_ALARMS}개까지 만들 수 있고, 마감까지 인증이 없으면 알림이 가요.</p>}
      <label>기상 시간
        <input type="time" value={f.wakeTime} onChange={(e) => set('wakeTime', e.target.value)} />
      </label>
      <div className="wake-field">요일
        <div className="wake-chips">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button key={d} type="button" className={`chip ${f.days.includes(d) ? 'on' : ''}`} onClick={() => toggleDay(d)}>{DOW[d]}</button>
          ))}
        </div>
      </div>
      <label>인증 시간 <span className="muted small">(목표 후 몇 분 안에)</span>
        <select value={f.windowMin} onChange={(e) => set('windowMin', Number(e.target.value))}>
          {[5, 10, 15, 20, 30].map((n) => <option key={n} value={n}>{n}분</option>)}
        </select>
      </label>
      <div className="wake-field">인증 방법
        <div className="wake-chips">
          {METHODS.map((m) => (
            <button key={m.id} type="button" className={`chip ${f.method === m.id ? 'on' : ''}`} onClick={() => set('method', m.id)}>{m.label}</button>
          ))}
        </div>
      </div>
      {levelHelp && (
        <div className="wake-field">난이도
          <div className="wake-chips">
            {LEVELS.map(([id, label]) => (
              <button key={id} type="button" className={`chip ${f.level === id ? 'on' : ''}`} onClick={() => set('level', id)}>{label}</button>
            ))}
          </div>
          <span className="muted small">{levelHelp[f.level]}</span>
        </div>
      )}
      {f.method === 'math' && (
        <div className="wake-field">문제 수
          <div className="wake-chips">
            {MATH_COUNTS.map((n) => (
              <button key={n} type="button" className={`chip ${f.mathCount === n ? 'on' : ''}`} onClick={() => set('mathCount', n)}>{n}문제</button>
            ))}
          </div>
        </div>
      )}
      <SoundPicker f={f} set={set} setF={setF} />
      <label>이름 <span className="muted small">(선택, 20자까지)</span>
        <input value={f.label} maxLength={20} placeholder="예: 운동 가는 날" onChange={(e) => set('label', e.target.value)} />
      </label>
      {f.method !== 'photo' && (
        trying ? (
          <div className="wake-try">
            <p className="muted small">연습이에요. 풀어도 기록되지 않아요.</p>
            {f.method === 'math' && <MathMission key={f.level + f.mathCount} level={f.level} count={f.mathCount} busy={false} onSolved={() => setTrying(false)} />}
            {f.method === 'typing' && <TypingMission key={f.level} level={f.level} busy={false} onSolved={() => setTrying(false)} />}
            {f.method === 'memory' && <MemoryMission key={f.level} level={f.level} busy={false} onSolved={() => setTimeout(() => setTrying(false), 700)} />}
            <button type="button" className="link small" onClick={() => setTrying(false)}>연습 닫기</button>
          </div>
        ) : <button type="button" className="btn small" onClick={() => setTrying(true)}>🎯 미리 풀어 보기</button>
      )}
      <p className="muted small">{f.wakeTime} 목표 → {toHHMM(toMin(f.wakeTime) - EARLY_MIN)}부터 인증 가능, {toHHMM(toMin(f.wakeTime) + f.windowMin)}까지 하면 성공</p>
      {error && <div className="error">{error}</div>}
      <button className="btn primary full" disabled={busy} onClick={save}>{busy ? '저장 중…' : first ? '기상 미션 시작하기' : '저장'}</button>
      {f.id && <button className="link small danger-link" disabled={busy} onClick={remove}>이 알람 지우기</button>}
    </section>
  );
}
