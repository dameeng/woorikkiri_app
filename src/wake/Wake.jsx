// =====================================================================
// ⏰ 기상 미션 (나만 쓰는 작은 앱, 박스 줄 두 번째 칸)
//   - WakeAppIcon: 박스 겉에 기상 시간과 🔥연속 일수, 지금 인증해야 하면 빨간 점
//   - WakeScreen: 오늘 인증 · 기록 · 설정
//   - 인증 방법: 🧮 암산(난이도·문제 수) / ⌨️ 따라 쓰기(난이도) / 🟦 3x3 순서 기억(난이도) / 📸 사진
// 인증 시각은 서버가 한국 시간으로 잰다 (supabase/migrations/021, 022)
// 사진은 일어났는지 확인하는 데만 쓰고 어디에도 저장하지 않는다.
// =====================================================================
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { addDays } from '../lib/date';
import { pushSupport, currentSubscription, enablePush } from '../lib/push';
import {
  DOW, DEFAULT_WAKE, EARLY_MIN, METHODS, LEVELS, MATH_COUNTS, MEMORY_LEN, methodText,
  kstNow, wakeStatus, lateMinutes, wakeStreak, monthStats, isWakeDay, toMin, toHHMM,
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
    api.wakeMine().then(setMine).catch(() => {});
  }, [now.day]);

  const s = mine?.settings;
  const st = s ? wakeStatus(s, mine.logs.find((l) => l.day === now.day), now) : 'off';
  const streak = s ? wakeStreak(s, mine.logs, now.day) : 0;
  const dot = st === 'open' || st === 'late';
  return (
    <span className="dock-date" aria-label={`기상 미션${s ? ` ${s.wakeTime}` : ''}${dot ? ', 지금 인증할 시간' : ''}`}>
      {s && s.enabled ? (
        <>
          <b className="dock-time">{s.wakeTime}</b>
          <small>{streak ? `🔥${streak}` : st === 'done' ? '☀️' : '기상'}</small>
        </>
      ) : <b>⏰</b>}
      {dot && <i className="dock-dot" />}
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
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    api.wakeMine().then((m) => { setMine(m); if (!m.settings) setEditing(true); }).catch((e) => setError(e.message));
  };
  useEffect(load, []);

  const s = mine?.settings;
  const todayLog = mine?.logs.find((l) => l.day === now.day);
  const st = wakeStatus(s, todayLog, now);

  // 인증할 시간이면 문제만 꽉 차게 (시계·기록·설정은 다 푼 뒤에)
  if (s && !editing && (st === 'open' || st === 'late')) {
    return <MissionOnly s={s} st={st} now={now} onDone={load} onBack={onBack} />;
  }

  return (
    <div className="page wake">
      <header className="topbar">
        <button className="link back-link" onClick={onBack}>‹ 돌아가기</button>
        <h2>⏰ 기상 미션</h2>
        {s ? <button className="link small" onClick={() => setEditing(!editing)}>{editing ? '닫기' : '⚙️ 설정'}</button> : <span />}
      </header>
      {error && <div className="error">{error}</div>}
      {!mine && !error && <div className="center-screen muted">불러오는 중…</div>}

      {mine && editing && (
        <WakeSettings first={!s} initial={{ ...DEFAULT_WAKE, ...s }} onSaved={() => { setEditing(false); load(); }} />
      )}

      {mine && s && <PushHint user={user} />}

      {mine && s && !editing && (
        <>
          <TodayCard s={s} st={st} now={now} log={todayLog} />
          <WakeRecord s={s} logs={mine.logs} today={now.day} />
        </>
      )}

      {mine && (
        <p className="muted small wake-tip">
          💡 휴대폰 기본 알람도 같은 시간에 맞춰 두세요. 웹앱은 꺼져 있을 때 소리를 낼 수 없어요. (안드로이드 앱 준비 중)
        </p>
      )}
    </div>
  );
}

/** 인증 시간: 문제 화면만. 위에는 남은 시간 한 줄, 아래에는 작은 나가기 */
function MissionOnly({ s, st, now, onDone, onBack }) {
  const left = (toMin(s.wakeTime) + s.windowMin) * 60 - (now.min * 60 + now.sec);
  return (
    <div className="wake-focus">
      <div className={`wake-focus-top ${st}`}>
        {st === 'open'
          ? <>⏳ {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} 안에 풀면 성공</>
          : <>⚠️ {lateMinutes(s, now)}분 늦었어요 · 지금이라도 풀어요</>}
      </div>
      <div className="wake-focus-body">
        <CheckIn s={s} onDone={onDone} />
      </div>
      <button className="link small wake-focus-out" onClick={onBack}>나가기</button>
    </div>
  );
}

/** 오늘 카드: 상태에 따라 안내 / 완료 (인증할 시간에는 MissionOnly 가 대신 나온다) */
function TodayCard({ s, st, now, log }) {
  const goal = toMin(s.wakeTime);
  const deadline = toHHMM(goal + s.windowMin);
  if (st === 'done') {
    return (
      <section className="card wake-today done">
        <div className="wake-big">☀️ {hhmm(log.wokeAt)}</div>
        <p>{log.lateMin ? `오늘은 ${log.lateMin}분 늦었어요. 내일은 제때!` : '오늘 기상 성공! 좋은 하루 보내세요'}</p>
      </section>
    );
  }
  if (st === 'off') return <section className="card"><p className="muted">기상 미션이 꺼져 있어요. ⚙️ 설정에서 켤 수 있어요.</p></section>;
  if (st === 'rest') {
    return <section className="card wake-today"><p>오늘({DOW[now.dow]})은 쉬는 날이에요 😴</p><p className="muted small">미션 요일: {s.days.map((d) => DOW[d]).join(' ')}</p></section>;
  }
  if (st === 'early') {
    return (
      <section className="card wake-today">
        <div className="wake-big">{s.wakeTime}</div>
        <p>오늘 목표 {s.wakeTime} · {deadline}까지 인증하면 성공</p>
        <p className="muted small">{toHHMM(goal - EARLY_MIN)}부터 인증할 수 있어요 · {methodText(s)}</p>
      </section>
    );
  }
  return null;
}

/** 인증: 설정한 방법으로. 다 풀면 서버에 기록 */
function CheckIn({ s, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true); setError('');
    try {
      await api.wakeCheckin(s.method);
      onDone();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  const props = { level: s.level, busy, onSolved: submit };
  return (
    <div className="wake-check">
      {s.method === 'math' && <MathMission {...props} count={s.mathCount} />}
      {s.method === 'typing' && <TypingMission {...props} />}
      {s.method === 'memory' && <MemoryMission {...props} />}
      {s.method === 'photo' && <PhotoMission {...props} />}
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
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const play = (order) => {
    setPhase('show'); setPos(0); setMsg('');
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const ON = 650, OFF = 250;
    order.forEach((step, i) => {
      timers.current.push(setTimeout(() => setLit(step), 500 + i * (ON + OFF)));
      timers.current.push(setTimeout(() => setLit(null), 500 + i * (ON + OFF) + ON));
    });
    timers.current.push(setTimeout(() => setPhase('input'), 500 + order.length * (ON + OFF)));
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

/** 기록: 연속·평균·이번 달 + 달력 */
function WakeRecord({ s, logs, today }) {
  const streak = wakeStreak(s, logs, today);
  const m = monthStats(s, logs, today);
  const ym = today.slice(0, 7);
  const first = `${ym}-01`;
  const pad = new Date(`${first}T00:00:00Z`).getUTCDay();
  const days = [];
  for (let d = first; d.startsWith(ym); d = addDays(d, 1)) days.push(d);
  const byDay = Object.fromEntries(logs.map((l) => [l.day, l]));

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
          const l = byDay[d];
          const cls = l ? (l.lateMin ? 'late' : 'ok') : d < today && isWakeDay(s, d) ? 'miss' : '';
          return (
            <span key={d} className={`wake-day ${cls} ${d === today ? 'today' : ''}`} title={l ? `${hhmm(l.wokeAt)} 기상${l.lateMin ? ` (지각 ${l.lateMin}분)` : ''}` : ''}>
              {Number(d.slice(8))}
            </span>
          );
        })}
      </div>
      <p className="muted small">초록 = 제때 · 노랑 = 늦게라도 인증 · 빨강 = 못 함</p>
    </section>
  );
}

/** 설정: 시간·요일·인증 시간·방법·난이도·켜기 */
function WakeSettings({ first, initial, onSaved }) {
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
    try { await api.saveWakeSettings(f); onSaved(); } catch (e) { setError(e.message); setBusy(false); }
  };
  const levelHelp = {
    math: { easy: '7 + 8 같은 한 자리', normal: '47 + 38, 23 × 6 같은 두 자리', hard: '486 + 357, 27 × 8 − 31 같은 세 자리·섞인 식' },
    typing: { easy: '"시작이 반이다" 같은 짧은 명언·속담', normal: '한 줄 명언', hard: '두 줄 가까운 긴 명언' },
    memory: { easy: `${MEMORY_LEN.easy}칸 순서`, normal: `${MEMORY_LEN.normal}칸 순서`, hard: `${MEMORY_LEN.hard}칸 순서` },
  }[f.method];

  return (
    <section className="card wake-settings">
      {first && <p className="wake-intro">아침에 일어나서 <b>암산 · 따라 쓰기 · 순서 기억 · 사진</b> 중 하나로 인증하는 미션이에요. 마감까지 인증이 없으면 알림이 가요.</p>}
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
      {!first && (
        <label className="wake-switch">
          <input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} /> 기상 미션 켜기
        </label>
      )}
      <p className="muted small">{f.wakeTime} 목표 → {toHHMM(toMin(f.wakeTime) - EARLY_MIN)}부터 인증 가능, {toHHMM(toMin(f.wakeTime) + f.windowMin)}까지 하면 성공</p>
      {error && <div className="error">{error}</div>}
      <button className="btn primary full" disabled={busy} onClick={save}>{busy ? '저장 중…' : first ? '기상 미션 시작하기' : '저장'}</button>
    </section>
  );
}
