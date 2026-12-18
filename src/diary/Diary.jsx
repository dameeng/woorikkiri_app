// =====================================================================
// 📔 내 일기: 나만 보는 하루 한 편 (미션 그룹·여행방과 상관없음)
//   - DiaryCard: 방 목록 화면 맨 아래 칸 (오늘 날짜·요일, 오늘 일기 미리보기)
//   - DiaryScreen: 일기장 (오늘 쓰기, 검색, 달력, 그달 일기 목록)
// 날짜는 한국 시간 기준. 자정이 지나면 화면을 켜 둔 채로도 날짜·요일이 바로 바뀐다.
// =====================================================================
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { addDays, msUntilMidnightKST, todayKST } from '../lib/date';

export const MOODS = [
  { id: 'great', icon: '😄', label: '최고' },
  { id: 'good', icon: '🙂', label: '좋음' },
  { id: 'soso', icon: '😐', label: '그냥' },
  { id: 'sad', icon: '😢', label: '슬픔' },
  { id: 'angry', icon: '😡', label: '화남' },
];
const MOOD = Object.fromEntries(MOODS.map((m) => [m.id, m]));
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const MAX = 2000;

/** '2026-12-19' → '12/19 (토)' */
export const dayText = (ymd) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))} (${DOW[new Date(`${ymd}T00:00:00Z`).getUTCDay()]})`;

/**
 * 오늘 날짜(한국 시간). 자정이 되면 바로 바뀐다.
 * 휴대폰은 화면이 꺼져 있으면 타이머가 멈출 수 있어서, 앱으로 돌아올 때도 한 번 더 확인한다.
 */
export function useTodayKST() {
  const [today, setToday] = useState(todayKST);
  useEffect(() => {
    let timer;
    const check = () => setToday(todayKST());
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { check(); schedule(); }, msUntilMidnightKST() + 500);
    };
    const onShow = () => { if (document.visibilityState === 'visible') { check(); schedule(); } };
    schedule();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, []);
  return today;
}

/** 방 목록 화면 맨 아래 📔 내 일기 칸 */
export function DiaryCard({ onOpen }) {
  const today = useTodayKST();
  const [entry, setEntry] = useState(undefined); // undefined: 불러오는 중, null: 아직 안 씀
  const [count, setCount] = useState(0);
  useEffect(() => {
    api.myDiary()
      .then((xs) => { setEntry(xs.find((x) => x.day === today) || null); setCount(xs.length); })
      .catch(() => setEntry(null));
  }, [today]);

  return (
    <button className="card diary-card" onClick={onOpen}>
      <div className="diary-card-head">
        <b>📔 내 일기</b>
        <span className="muted small">{dayText(today)} 오늘</span>
      </div>
      {entry ? (
        <span className="diary-card-body">
          {entry.mood && <span className="diary-mood-sm">{MOOD[entry.mood].icon}</span>}
          <span className="diary-preview">{entry.body}</span>
        </span>
      ) : (
        <span className="muted">{entry === undefined ? '불러오는 중…' : '오늘 하루는 어땠어요? 눌러서 적어 보세요 ✏️'}</span>
      )}
      <span className="muted small">나만 볼 수 있어요{count ? ` · 지금까지 ${count}편` : ''} ›</span>
    </button>
  );
}

/** 한 날의 일기 쓰기·고치기 */
function DiaryEditor({ day, today, entry, onSaved, onDirty }) {
  const [mood, setMood] = useState(entry?.mood || null);
  const [body, setBody] = useState(entry?.body || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const dirty = body !== (entry?.body || '') || mood !== (entry?.mood || null);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);

  const save = async () => {
    if (!body.trim()) return setError('일기를 적어 주세요');
    setBusy(true);
    setError('');
    try {
      await api.saveDiary(day, mood, body);
      setSaved(true);
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!confirm(`${dayText(day)} 일기를 지울까요? 지우면 되돌릴 수 없어요.`)) return;
    setBusy(true);
    try {
      await api.deleteDiary(day);
      setBody('');
      setMood(null);
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack diary-editor">
      <div className="trip-card-head">
        <h3>{dayText(day)} {day === today ? <span className="diary-today">오늘</span> : <span className="muted small">{Math.round((new Date(today) - new Date(day)) / 864e5)}일 전</span>}</h3>
        {entry && <span className="muted small">{saved && !dirty ? '저장됨 ✓' : ''}</span>}
      </div>
      <div className="diary-moods">
        {MOODS.map((m) => (
          <button key={m.id} className={mood === m.id ? 'on' : ''} onClick={() => { setMood(mood === m.id ? null : m.id); setSaved(false); }} aria-label={m.label}>
            <span>{m.icon}</span><small>{m.label}</small>
          </button>
        ))}
      </div>
      <textarea
        className="diary-text" rows={7} maxLength={MAX} value={body}
        placeholder={day === today ? '오늘 있었던 일, 생각, 고마웠던 것…' : '이날 있었던 일을 적어요'}
        onChange={(e) => { setBody(e.target.value); setError(''); setSaved(false); }}
      />
      <div className="diary-foot">
        <span className="muted small">{body.length} / {MAX}</span>
        <div className="diary-foot-btns">
          {entry && <button className="link danger-link small" disabled={busy} onClick={remove}>지우기</button>}
          <button className="btn primary small" disabled={busy || !dirty} onClick={save}>{busy ? '저장 중…' : entry ? '고치기' : '저장'}</button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
    </section>
  );
}

/** 찾은 글자를 형광펜으로 */
function Highlight({ text, q }) {
  if (!q) return text;
  const lower = text.toLowerCase();
  const key = q.toLowerCase();
  const out = [];
  let i = 0;
  for (let at = lower.indexOf(key); at !== -1; at = lower.indexOf(key, i)) {
    out.push(text.slice(i, at), <mark key={at}>{text.slice(at, at + key.length)}</mark>);
    i = at + key.length;
  }
  out.push(text.slice(i));
  return out;
}

/** 찾은 곳 앞뒤만 잘라서 보여 준다 */
function snippet(body, q) {
  const at = body.toLowerCase().indexOf(q.toLowerCase());
  const from = Math.max(0, at - 20);
  return (from > 0 ? '…' : '') + body.slice(from, at + q.length + 60).replace(/\s+/g, ' ') + (at + q.length + 60 < body.length ? '…' : '');
}

/** 📔 일기장 화면 */
export function DiaryScreen({ onBack }) {
  const today = useTodayKST();
  const [entries, setEntries] = useState(null);
  const [sel, setSel] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const dirty = useRef(false);
  const prevToday = useRef(today);

  const load = () => api.myDiary().then(setEntries).catch((e) => { setError(e.message); setEntries((x) => x || []); });
  useEffect(() => { load(); }, []);

  // 자정이 지나면: 오늘 칸을 보고 있었고 쓰던 글이 없으면 새 오늘로 넘어간다
  useEffect(() => {
    if (prevToday.current === today) return;
    if (sel === prevToday.current && !dirty.current) {
      setSel(today);
      setMonth(today.slice(0, 7));
    }
    prevToday.current = today;
  }, [today, sel]);

  const byDay = useMemo(() => new Map((entries || []).map((e) => [e.day, e])), [entries]);
  const s = q.trim();
  const found = useMemo(
    () => (s ? (entries || []).filter((e) => e.body.toLowerCase().includes(s.toLowerCase()) || MOOD[e.mood]?.label === s) : []),
    [entries, s]
  );

  const open = (day) => {
    if (dirty.current && day !== sel && !confirm('저장하지 않은 글이 있어요. 다른 날로 갈까요?')) return;
    dirty.current = false;
    setSel(day);
    setMonth(day.slice(0, 7));
    setQ('');
    setSearching(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // 🔍 검색을 누르면: 검색 칸 + 달력 (본 화면은 일기 글)
  const [searching, setSearching] = useState(false);
  const [shown, setShown] = useState(20); // 지난 일기 몇 편까지 보여 줄지
  const others = (entries || []).filter((e) => e.day !== sel);

  // 달력: 그달 1일의 요일만큼 빈칸 → 1일 ~ 말일
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const blanks = new Date(`${first}T00:00:00Z`).getUTCDay();
  const days = [];
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  const prevMonth = addDays(first, -1).slice(0, 7);
  const nextMonth = addDays(days[days.length - 1], 1).slice(0, 7);
  const monthEntries = (entries || []).filter((e) => e.day.startsWith(month));

  return (
    <div className="page diary">
      <header className="topbar">
        <button className="link back-link" onClick={onBack}>‹ 돌아가기</button>
        <h2>📔 내 일기</h2>
        <button className={`link diary-search-btn ${searching ? 'on' : ''}`} onClick={() => { setSearching(!searching); setQ(''); setMonth(sel.slice(0, 7)); }}>
          {searching ? '닫기' : '🔍 검색'}
        </button>
      </header>

      {error && <div className="error">{error}</div>}
      {!entries && <div className="center-screen muted">일기장을 여는 중…</div>}

      {/* 🔍 검색: 낱말로 찾기 + 달력으로 날짜 찾기 */}
      {entries && searching && (
        <>
          <section className="card stack">
            <input autoFocus type="search" placeholder="낱말로 찾기 (예: 제주, 운동, 슬픔)" value={q} maxLength={50} onChange={(e) => setQ(e.target.value)} />
            {s && <div className="muted small">'{s}' {found.length}편 찾았어요</div>}
            {s && found.map((e) => (
              <button key={e.day} className="diary-row" onClick={() => open(e.day)}>
                <span className="diary-row-day">{e.mood ? MOOD[e.mood].icon : '📝'} {dayText(e.day)} <span className="muted small">{e.day.slice(0, 4)}</span></span>
                <span className="small"><Highlight text={snippet(e.body, s)} q={s} /></span>
              </button>
            ))}
          </section>

          <section className="card stack">
            <div className="trip-card-head">
              <button className="link" onClick={() => setMonth(prevMonth)}>‹</button>
              <h3>{y}년 {m}월 <span className="muted small">{monthEntries.length}편</span></h3>
              <button className="link" disabled={nextMonth > today.slice(0, 7)} onClick={() => setMonth(nextMonth)}>›</button>
            </div>
            <div className="diary-cal">
              {DOW.map((d) => <span key={d} className="diary-dow">{d}</span>)}
              {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
              {days.map((d) => {
                const e = byDay.get(d);
                const cls = ['diary-day', d === sel && 'sel', d === today && 'today', e && 'has'].filter(Boolean).join(' ');
                return (
                  <button key={d} className={cls} disabled={d > today} onClick={() => open(d)}>
                    <small>{Number(d.slice(8))}</small>
                    <span>{e ? (e.mood ? MOOD[e.mood].icon : '📝') : ''}</span>
                  </button>
                );
              })}
            </div>
            <p className="muted small">날짜를 누르면 그날 일기로 가요.</p>
          </section>
        </>
      )}

      {/* 본 화면: 고른 날(처음엔 오늘) 쓰기 + 지난 일기 글 */}
      {entries && !searching && (
        <>
          <DiaryEditor
            key={sel} day={sel} today={today} entry={byDay.get(sel)}
            onSaved={load} onDirty={(v) => { dirty.current = v; }}
          />
          {sel !== today && <button className="btn small diary-go-today" onClick={() => open(today)}>오늘 일기로 ›</button>}

          {others.length > 0 && <h3 className="diary-feed-title">지난 일기 <span className="muted small">{others.length}편</span></h3>}
          {others.slice(0, shown).map((e) => (
            <button key={e.day} className="card diary-entry" onClick={() => open(e.day)}>
              <span className="diary-entry-head">
                <b>{dayText(e.day)}</b>
                <span className="muted small">{e.day.slice(0, 4) !== today.slice(0, 4) ? `${e.day.slice(0, 4)}년` : ''}</span>
                {e.mood && <span className="diary-entry-mood">{MOOD[e.mood].icon} {MOOD[e.mood].label}</span>}
              </span>
              <span className="diary-entry-body">{e.body}</span>
            </button>
          ))}
          {others.length > shown && <button className="btn small diary-go-today" onClick={() => setShown(shown + 20)}>더 보기</button>}
          {others.length === 0 && <p className="muted small center-text">쓴 일기가 쌓이면 여기에 차례로 보여요. 지난 날짜는 🔍 검색의 달력에서 골라 쓸 수 있어요.</p>}
        </>
      )}
    </div>
  );
}
