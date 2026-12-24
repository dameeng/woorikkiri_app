// =====================================================================
// ⏰ 기상 미션 (나만 쓰는 작은 앱, 박스 줄 두 번째 칸)
//   - WakeAppIcon: 박스 겉에 기상 시간과 🔥연속 일수, 지금 인증해야 하면 빨간 점
//   - WakeScreen: 오늘 인증(사진 또는 암산) · 기록 · 설정 · 깨워 줄 친구 · 내가 깨워 줄 친구
// 인증 시각은 서버가 한국 시간으로 잰다 (supabase/migrations/021_기상_미션.sql)
// 사진은 일어났는지 확인하는 데만 쓰고 어디에도 저장하지 않는다.
// =====================================================================
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { addDays } from '../lib/date';
import { pushSupport, currentSubscription, enablePush } from '../lib/push';
import {
  DOW, DEFAULT_WAKE, EARLY_MIN, kstNow, wakeStatus, lateMinutes, wakeStreak, monthStats, isWakeDay,
  toMin, toHHMM, mathQuestion,
} from './rules';

const MATH_COUNT = 3;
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
  const [friendLate, setFriendLate] = useState(false);
  useEffect(() => {
    api.wakeMine().then(setMine).catch(() => {});
    api.wakeFriends().then((fs) => setFriendLate(fs.some((f) => wakeStatus(f.settings, f.today, now) === 'late'))).catch(() => {});
  }, [now.day, Math.floor(now.min / 5)]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = mine?.settings;
  const st = s ? wakeStatus(s, mine.logs.find((l) => l.day === now.day), now) : 'off';
  const streak = s ? wakeStreak(s, mine.logs, now.day) : 0;
  const dot = st === 'open' || st === 'late' || friendLate;
  return (
    <span className="dock-date" aria-label={`기상 미션${s ? ` ${s.wakeTime}` : ''}${dot ? ', 지금 확인할 것 있음' : ''}`}>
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

/** 이 기기 알림이 꺼져 있으면 켜기 버튼 (기상 알림은 푸시로 온다) */
function PushHint({ user }) {
  const [state, setState] = useState(null); // null: 확인 중, 'on', 'off', 'no'
  const [error, setError] = useState('');
  useEffect(() => {
    const sup = pushSupport();
    if (sup === 'mock') { setState('on'); return; }
    if (sup !== 'ok') { setState('no'); return; }
    currentSubscription().then((s) => setState(s ? 'on' : 'off')).catch(() => setState('off'));
  }, []);
  if (state === 'on' || state === null) return null;
  if (state === 'no') return <p className="error">이 기기에서는 알림을 받을 수 없어요. 친구가 깨워도 알림이 안 와요. (아이폰은 홈 화면에 추가한 앱에서 켤 수 있어요)</p>;
  const on = async () => {
    setError('');
    try { await enablePush(user.id); setState('on'); } catch (e) { setError(e.message); }
  };
  return (
    <section className="card wake-push">
      <p><b>🔔 이 기기 알림이 꺼져 있어요</b><br /><span className="muted small">켜야 "인증 시간 지났어요"와 친구의 👊 깨우기를 받을 수 있어요.</span></p>
      <button className="btn primary small" onClick={on}>알림 켜기</button>
      {error && <div className="error">{error}</div>}
    </section>
  );
}

export function WakeScreen({ user, onBack }) {
  const now = useKstNow();
  const [mine, setMine] = useState(null);
  const [friends, setFriends] = useState([]);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');

  const load = () => {
    api.wakeMine().then((m) => { setMine(m); if (!m.settings) setEditing(true); }).catch((e) => setError(e.message));
    api.wakeFriends().then(setFriends).catch(() => {});
  };
  useEffect(load, []);
  useEffect(() => { // 친구 상태는 30초마다 새로
    const t = setInterval(() => api.wakeFriends().then(setFriends).catch(() => {}), 30000);
    return () => clearInterval(t);
  }, []);

  const s = mine?.settings;
  const todayLog = mine?.logs.find((l) => l.day === now.day);
  const st = wakeStatus(s, todayLog, now);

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
        <WakeSettings
          first={!s}
          initial={s || DEFAULT_WAKE}
          buddies={mine.buddies}
          onSaved={() => { setEditing(false); load(); }}
          onBuddies={load}
        />
      )}

      {mine && (s || friends.length > 0) && <PushHint user={user} />}

      {mine && s && !editing && (
        <>
          <TodayCard s={s} st={st} now={now} log={todayLog} onDone={load} />
          <WakeRecord s={s} logs={mine.logs} today={now.day} />
          <section className="card">
            <h3>나를 깨워 줄 친구</h3>
            {mine.buddies.length
              ? <p>{mine.buddies.map((b) => b.nickname).join(', ')} <span className="muted small">· 마감까지 인증이 없으면 알림이 가요</span></p>
              : <p className="muted">아직 없어요. ⚙️ 설정에서 골라 두면, 못 일어났을 때 친구가 깨워 줘요.</p>}
          </section>
        </>
      )}

      {friends.length > 0 && <FriendsCard friends={friends} now={now} onChange={() => api.wakeFriends().then(setFriends)} />}

      {mine && (
        <p className="muted small wake-tip">
          💡 휴대폰 기본 알람도 같은 시간에 맞춰 두세요. 웹앱은 꺼져 있을 때 소리를 낼 수 없어요. (안드로이드 앱 준비 중)
        </p>
      )}
    </div>
  );
}

/** 오늘 카드: 상태에 따라 안내 / 인증 / 완료 */
function TodayCard({ s, st, now, log, onDone }) {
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
        <p className="muted small">{toHHMM(goal - EARLY_MIN)}부터 인증할 수 있어요</p>
      </section>
    );
  }
  const left = (goal + s.windowMin) * 60 - (now.min * 60 + now.sec);
  return (
    <section className={`card wake-today ${st}`}>
      <div className="wake-big">{toHHMM(now.min)}<small>:{String(now.sec).padStart(2, '0')}</small></div>
      <p>
        {st === 'open'
          ? <>⏳ {Math.floor(left / 60)}분 {left % 60}초 안에 인증하면 성공</>
          : <>⚠️ 마감({deadline})이 {lateMinutes(s, now)}분 지났어요. 지금이라도 인증하세요</>}
      </p>
      <CheckIn method={s.method} onDone={onDone} />
    </section>
  );
}

/** 인증: 📸 사진(앱에서 바로 찍기, 저장 안 함) 또는 🧮 암산 3문제 */
function CheckIn({ method: initial, onDone }) {
  const [method, setMethod] = useState(initial);
  const [photo, setPhoto] = useState(null);
  const [q, setQ] = useState(mathQuestion);
  const [solved, setSolved] = useState(0);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  const submit = async (m) => {
    setBusy(true); setError('');
    try {
      await api.wakeCheckin(m);
      onDone();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const check = (e) => {
    e.preventDefault();
    if (answer.trim() === '') { setError('답을 적어 주세요'); return; }
    if (Number(answer) !== q.answer) {
      setError(`틀렸어요 (${q.text} = ${q.answer}). 새 문제로 다시!`);
      setQ(mathQuestion()); setAnswer('');
      return;
    }
    setError(''); setAnswer('');
    if (solved + 1 >= MATH_COUNT) { setSolved(MATH_COUNT); submit('math'); return; }
    setSolved(solved + 1); setQ(mathQuestion());
  };

  return (
    <div className="wake-check">
      {method === 'photo' ? (
        <>
          <input
            ref={fileRef} type="file" accept="image/*" capture="environment" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhoto(URL.createObjectURL(f)); e.target.value = ''; }}
          />
          {photo ? (
            <>
              <img className="wake-photo" src={photo} alt="찍은 사진" />
              <button className="btn primary big full" disabled={busy} onClick={() => submit('photo')}>{busy ? '인증 중…' : '☀️ 일어났어요! 인증하기'}</button>
              <button className="link small" onClick={() => fileRef.current?.click()}>다시 찍기</button>
            </>
          ) : (
            <button className="btn primary big full" onClick={() => fileRef.current?.click()}>📸 세면대·창밖 사진 찍기</button>
          )}
          <p className="muted small">침대에서 일어나 걸어가서 찍어요. 사진은 저장되지 않아요.</p>
        </>
      ) : (
        <form onSubmit={check} className="wake-math">
          <div className="wake-q">{q.text} = ?</div>
          <input inputMode="numeric" pattern="-?[0-9]*" value={answer} autoFocus onChange={(e) => { setAnswer(e.target.value); setError(''); }} placeholder="답" />
          <button className="btn primary big full" disabled={busy}>{busy ? '인증 중…' : `확인 (${solved + 1}/${MATH_COUNT})`}</button>
        </form>
      )}
      {error && <div className="error">{error}</div>}
      <button className="link small" onClick={() => { setMethod(method === 'photo' ? 'math' : 'photo'); setError(''); }}>
        {method === 'photo' ? '🧮 암산으로 바꾸기' : '📸 사진으로 바꾸기'}
      </button>
    </div>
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

/** 설정: 시간·요일·인증 시간·방법·켜기 + 깨워 줄 친구 */
function WakeSettings({ first, initial, buddies, onSaved, onBuddies }) {
  const [f, setF] = useState(initial);
  const [cands, setCands] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.wakeCandidates().then(setCands).catch(() => setCands([])); }, []);
  const set = (k, v) => setF({ ...f, [k]: v });
  const toggleDay = (d) => set('days', f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d].sort());

  const save = async () => {
    if (!f.days.length) { setError('요일을 하루 이상 골라 주세요'); return; }
    if (f.wakeTime >= '23:00') { setError('기상 시간은 23시 전으로 정해 주세요'); return; }
    setBusy(true); setError('');
    try { await api.saveWakeSettings(f); onSaved(); } catch (e) { setError(e.message); setBusy(false); }
  };
  const buddy = async (fn, id) => {
    setError('');
    try { await fn(id); onBuddies(); } catch (e) { setError(e.message); }
  };
  const picked = new Set(buddies.map((b) => b.id));

  return (
    <>
      <section className="card wake-settings">
        {first && <p className="wake-intro">아침에 일어나서 <b>사진이나 암산으로 인증</b>하는 미션이에요. 마감까지 인증이 없으면 나와 친구들에게 알림이 가고, 친구가 👊 깨우기를 눌러 줄 수 있어요.</p>}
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
            <button type="button" className={`chip ${f.method === 'photo' ? 'on' : ''}`} onClick={() => set('method', 'photo')}>📸 사진</button>
            <button type="button" className={`chip ${f.method === 'math' ? 'on' : ''}`} onClick={() => set('method', 'math')}>🧮 암산 3문제</button>
          </div>
        </div>
        {!first && (
          <label className="wake-switch">
            <input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} /> 기상 미션 켜기
          </label>
        )}
        <p className="muted small">{f.wakeTime} 목표 → {toHHMM(toMin(f.wakeTime) - EARLY_MIN)}부터 인증 가능, {toHHMM(toMin(f.wakeTime) + f.windowMin)}까지 하면 성공</p>
        {error && <div className="error">{error}</div>}
        <button className="btn primary full" disabled={busy} onClick={save}>{busy ? '저장 중…' : first ? '기상 미션 시작하기' : '저장'}</button>
      </section>

      {!first && (
        <section className="card">
          <h3>나를 깨워 줄 친구 <span className="muted small">{buddies.length}/10</span></h3>
          <p className="muted small">미션 그룹·여행방을 같이 쓰는 친구 중에서 골라요. 고른 친구는 내 기상 시간과 기록을 볼 수 있어요.</p>
          {cands === null ? <p className="muted">불러오는 중…</p> : cands.length === 0 ? (
            <p className="muted">같은 방을 쓰는 친구가 아직 없어요.</p>
          ) : (
            <div className="wake-chips">
              {cands.map((c) => (
                <button key={c.id} type="button" className={`chip ${picked.has(c.id) ? 'on' : ''}`}
                  onClick={() => buddy(picked.has(c.id) ? api.removeWakeBuddy : api.addWakeBuddy, c.id)}>
                  {picked.has(c.id) ? '✓ ' : '+ '}{c.nickname}
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

/** 내가 깨워 줄 친구들: 오늘 상태 + 👊 깨우기 */
function FriendsCard({ friends, now, onChange }) {
  const [msg, setMsg] = useState({});
  const poke = async (f) => {
    try {
      await api.wakePoke(f.id);
      setMsg({ ...msg, [f.id]: '👊 깨웠어요!' });
    } catch (e) {
      setMsg({ ...msg, [f.id]: e.message });
    }
    onChange();
  };
  const leave = async (f) => {
    if (!confirm(`${f.nickname}님을 그만 깨울까요? 더 이상 알림이 오지 않아요.`)) return;
    await api.leaveWakeBuddy(f.id);
    onChange();
  };

  return (
    <section className="card">
      <h3>내가 깨워 줄 친구</h3>
      {friends.map((f) => {
        const st = wakeStatus(f.settings, f.today, now);
        const text = {
          done: `☀️ ${f.today && hhmm(f.today.wokeAt)} 기상${f.today?.lateMin ? ` (지각 ${f.today.lateMin}분)` : ''}`,
          late: `😴 아직 안 일어났어요 (목표 ${f.settings?.wakeTime})`,
          open: `⏳ 지금 인증할 시간 (목표 ${f.settings?.wakeTime})`,
          early: `목표 ${f.settings?.wakeTime}`,
          rest: '오늘은 쉬는 날',
          off: '기상 미션 꺼 둠',
        }[st];
        return (
          <div key={f.id} className={`wake-friend ${st}`}>
            <div>
              <b>{f.nickname}</b>
              <div className="small">{text}</div>
              {msg[f.id] && <div className="muted small">{msg[f.id]}</div>}
            </div>
            {st === 'late'
              ? <button className="btn primary small" onClick={() => poke(f)}>👊 깨우기</button>
              : <button className="link small" onClick={() => leave(f)}>그만 깨우기</button>}
          </div>
        );
      })}
    </section>
  );
}
