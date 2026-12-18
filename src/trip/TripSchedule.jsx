// =====================================================================
// 📅 하루별 탭: 날짜를 고르면 그날 함께하는 사람, 숙소, 일정, 경비, 메모를 한 화면에서 보고 고친다.
// 사람마다 여행 이름 · 도착 · 떠나는 시각이 다를 수 있다.
// =====================================================================
import { useMemo, useState } from 'react';
import { CAT, DAY_LOAD, FIRST, LAST, PRESETS, TRIP_DAYS, dayLabel, hm, md, presentOn, searchPlaces } from './common';
import { ExpenseEditor, ExpenseRow, won } from './TripMoney';

// 마지막 날(떠나는 날). 여행방마다 날짜가 달라서 그때그때 계산한다
const lastDay = () => TRIP_DAYS[TRIP_DAYS.length - 1];

/** 아래에서 올라오는 편집 창 */
function Sheet({ title, onClose, children }) {
  return (
    <div className="modal-bg trip-modal" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label="닫기">×</button>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

/** 이름표 (그날 없는 사람은 줄 긋기) */
function People({ ids, members, nameOf, day, infoOf, onlyListed }) {
  const list = onlyListed ? members.filter((m) => ids.includes(m.id)) : members;
  return (
    <div className="trip-people">
      {list.map((m) => {
        const inIt = ids.includes(m.id) && (!day || presentOn(infoOf(m.id), day));
        return <span key={m.id} className={`trip-person ${inIt ? '' : 'off'}`}>{nameOf(m.id)}</span>;
      })}
    </div>
  );
}

/** 장소 찾기: 이름을 치면 목록에서 고른다 */
function PlacePicker({ places, value, onPick, preferCat }) {
  const [q, setQ] = useState('');
  const found = useMemo(() => searchPlaces(places, q, preferCat), [places, q, preferCat]);
  if (value) {
    return (
      <div className="trip-picked-place">
        <span>📍 {value}</span>
        <button className="link small" onClick={() => onPick(null)}>빼기</button>
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: 6 }}>
      <input type="search" placeholder="장소 목록에서 찾기 (예: 성판악, 펜션)" value={q} onChange={(e) => setQ(e.target.value)} />
      {found.map((p) => (
        <button key={p.id} className="trip-drop-item trip-find-row" onClick={() => { onPick(p); setQ(''); }}>
          <span>{CAT[p.cat].icon} {p.name}</span><span className="muted small">{p.region}</span>
        </button>
      ))}
      {q.trim() && found.length === 0 && <p className="muted small">목록에 없어요. 위치 없이 이름만 저장할 수 있어요.</p>}
    </div>
  );
}

/** 내 여행 정보: 여행에서 쓸 이름, 도착·떠나는 날짜와 시각 */
function MemberEditor({ me, myInfo, members, nameOf, infoOf, onSave, onClose }) {
  const [name, setName] = useState(myInfo?.name || '');
  const [aDay, setADay] = useState((myInfo?.arriveAt || FIRST).slice(0, 10));
  const [aTime, setATime] = useState(myInfo?.arriveAt ? hm(myInfo.arriveAt) : '14:00');
  const [lDay, setLDay] = useState((myInfo?.leaveAt || LAST).slice(0, 10));
  const [lTime, setLTime] = useState(myInfo?.leaveAt ? hm(myInfo.leaveAt) : '18:00');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const arriveAt = `${aDay}T${aTime}`;
    const leaveAt = `${lDay}T${lTime}`;
    if (name.trim().length > 10) return setError('이름은 10자까지 쓸 수 있어요');
    if (arriveAt > leaveAt) return setError('떠나는 시각이 도착보다 빨라요');
    setBusy(true);
    try {
      await onSave({ name, arriveAt, leaveAt });
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Sheet title="내 여행 정보" onClose={onClose}>
      <label className="trip-field">
        <span>여행에서 쓸 이름</span>
        <input value={name} maxLength={10} placeholder={`비우면 닉네임(${me.nickname})으로 보여요`} onChange={(e) => { setName(e.target.value); setError(''); }} />
      </label>
      <div className="trip-field">
        <span>도착</span>
        <div className="trip-when">
          <select value={aDay} onChange={(e) => { setADay(e.target.value); setError(''); }}>
            {TRIP_DAYS.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
          </select>
          <input type="time" value={aTime} onChange={(e) => { setATime(e.target.value); setError(''); }} />
        </div>
      </div>
      <div className="trip-field">
        <span>떠남</span>
        <div className="trip-when">
          <select value={lDay} onChange={(e) => { setLDay(e.target.value); setError(''); }}>
            {TRIP_DAYS.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
          </select>
          <input type="time" value={lTime} onChange={(e) => { setLTime(e.target.value); setError(''); }} />
        </div>
      </div>
      <p className="muted small">이 날짜 밖의 일정에서는 자동으로 빠져요.</p>
      {error && <div className="error">{error}</div>}
      <button className="btn primary" disabled={busy} onClick={save}>저장</button>

      <div className="trip-everyone">
        <b>모두의 여행 정보</b>
        {members.map((m) => {
          const i = infoOf(m.id);
          return (
            <div key={m.id} className="trip-everyone-row">
              <span>{nameOf(m.id)}{i?.name && <span className="muted small"> ({m.nickname})</span>}</span>
              <span className="muted small">
                {i?.arriveAt ? `${md(i.arriveAt)} ${hm(i.arriveAt)} ~ ${md(i.leaveAt)} ${hm(i.leaveAt)}` : '아직 안 정했어요'}
              </span>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

/** 숙소 · 고정 일정 추가와 고치기 */
function EventEditor({ initial, places, members, nameOf, infoOf, onSave, onDelete, onClose }) {
  const isStay = initial.kind === 'stay';
  const [title, setTitle] = useState(initial.title || '');
  const [day, setDay] = useState(initial.startAt.slice(0, 10));
  const [start, setStart] = useState(hm(initial.startAt));
  const [end, setEnd] = useState(hm(initial.endAt));
  const nightsOf = () => Math.max(1, TRIP_DAYS.indexOf(initial.endAt.slice(0, 10)) - TRIP_DAYS.indexOf(initial.startAt.slice(0, 10)));
  const [nights, setNights] = useState(isStay ? nightsOf() : 1);
  const [place, setPlace] = useState(initial.lat ? { id: initial.placeId, name: initial.placeName || initial.title, lat: initial.lat, lng: initial.lng } : null);
  const [people, setPeople] = useState(initial.people);
  const [dayLoad, setDayLoad] = useState(initial.dayLoad || '');
  const [memo, setMemo] = useState(initial.memo || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const stayDays = TRIP_DAYS.slice(0, -1);
  const maxNights = TRIP_DAYS.length - 1 - TRIP_DAYS.indexOf(day);

  const usePreset = (p) => {
    setTitle(p.title); setDay(p.day); setStart(p.start); setEnd(p.end);
    setPlace({ id: null, name: p.title, lat: p.lat, lng: p.lng });
    if (p.dayLoad) setDayLoad(p.dayLoad);
    setPeople(members.filter((m) => presentOn(infoOf(m.id), p.day)).map((m) => m.id));
    setError('');
  };
  const togglePerson = (id) => setPeople((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));

  const save = async () => {
    const t = title.trim();
    if (!t) return setError('이름을 입력해 주세요');
    if (t.length > 40) return setError('이름은 40자까지 쓸 수 있어요');
    if (!people.length) return setError('함께하는 사람을 한 명 이상 골라 주세요');
    let startAt, endAt;
    if (isStay) {
      const n = Math.min(nights, maxNights);
      startAt = `${day}T15:00`;
      endAt = `${TRIP_DAYS[TRIP_DAYS.indexOf(day) + n]}T11:00`;
    } else {
      startAt = `${day}T${start}`;
      endAt = `${day}T${end}`;
      if (endAt < startAt) return setError('끝나는 시각이 시작보다 빨라요');
    }
    setBusy(true);
    try {
      await onSave({
        id: initial.id, kind: initial.kind, title: t, startAt, endAt, people,
        placeId: place?.id || null, lat: place?.lat ?? null, lng: place?.lng ?? null,
        dayLoad: isStay ? null : dayLoad || null, memo,
      });
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(`"${initial.title}"을(를) 지울까요?`)) return;
    setBusy(true);
    try {
      await onDelete(initial.id);
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Sheet title={`${isStay ? '숙소' : '일정'} ${initial.id ? '고치기' : '추가'}`} onClose={onClose}>
      {!isStay && !initial.id && PRESETS.length > 0 && (
        <div className="trip-field">
          <span>자주 쓰는 일정</span>
          <div className="trip-chips">
            {PRESETS.map((p) => <button key={p.key} className="chip" onClick={() => usePreset(p)}>{p.label}</button>)}
          </div>
        </div>
      )}
      <label className="trip-field">
        <span>이름</span>
        <input value={title} maxLength={40} placeholder={isStay ? '예: 바닷가 펜션' : '예: 일출 보러 가기'} onChange={(e) => { setTitle(e.target.value); setError(''); }} />
      </label>
      <div className="trip-field">
        <span>장소 (선택)</span>
        <PlacePicker
          places={places}
          preferCat={isStay ? 'stay' : null}
          value={place?.name}
          onPick={(p) => { setPlace(p && { id: p.id, name: p.name, lat: p.lat, lng: p.lng }); if (p && !title.trim()) setTitle(p.name); }}
        />
      </div>
      {isStay ? (
        <div className="trip-field">
          <span>체크인 · 몇 박</span>
          <div className="trip-when">
            <select value={day} onChange={(e) => setDay(e.target.value)}>
              {stayDays.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
            </select>
            <select value={Math.min(nights, maxNights)} onChange={(e) => setNights(Number(e.target.value))}>
              {Array.from({ length: maxNights }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}박</option>)}
            </select>
          </div>
        </div>
      ) : (
        <div className="trip-field">
          <span>날짜 · 시간</span>
          <div className="trip-when">
            <select value={day} onChange={(e) => setDay(e.target.value)}>
              {TRIP_DAYS.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
            </select>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            <span>~</span>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
      )}
      <div className="trip-field">
        <span>함께하는 사람</span>
        <div className="trip-chips">
          {members.map((m) => (
            <button key={m.id} className={`chip ${people.includes(m.id) ? 'on' : ''}`} onClick={() => { togglePerson(m.id); setError(''); }}>
              {nameOf(m.id)}
            </button>
          ))}
        </div>
        <p className="muted small">빠진 사람은 같은 시간에 자기 일정을 따로 넣을 수 있어요.</p>
      </div>
      {!isStay && (
        <div className="trip-field">
          <span>그날 남은 시간 (자동 일정 짤 때 써요)</span>
          <div className="trip-chips">
            {Object.entries(DAY_LOAD).map(([k, label]) => (
              <button key={k} className={`chip ${dayLoad === k ? 'on' : ''}`} onClick={() => setDayLoad(dayLoad === k ? '' : k)}>{label}</button>
            ))}
          </div>
        </div>
      )}
      <label className="trip-field">
        <span>메모 (선택)</span>
        <input value={memo} maxLength={300} placeholder={isStay ? '예: 체크인 15시, 주차 가능' : '예: 탐방 예약 번호, 아이젠 챙기기'} onChange={(e) => setMemo(e.target.value)} />
      </label>
      {error && <div className="error">{error}</div>}
      <button className="btn primary" disabled={busy} onClick={save}>저장</button>
      {initial.id && <button className="link danger-link" disabled={busy} onClick={remove}>지우기</button>}
    </Sheet>
  );
}

/** 📝 그날 메모·준비물 (체크리스트) */
function DayNotes({ notes, onAdd, onToggle, onDelete }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onAdd(text);
      setText('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {notes.map((n) => (
        <div key={n.id} className={`trip-note-row ${n.done ? 'done' : ''}`}>
          <label>
            <input type="checkbox" checked={n.done} onChange={() => onToggle(n.id, !n.done)} />
            <span>{n.body}</span>
          </label>
          <button className="link small" aria-label="메모 지우기" onClick={() => onDelete(n.id)}>✕</button>
        </div>
      ))}
      <form className="trip-search-row" onSubmit={add}>
        <input placeholder="예: 렌터카 예약번호, 아이젠 챙기기" value={text} maxLength={100} onChange={(e) => setText(e.target.value)} />
        <button className="btn small" disabled={busy || !text.trim()}>추가</button>
      </form>
      {error && <div className="error small">{error}</div>}
    </>
  );
}

/**
 * 📅 하루별 탭: 위에서 날짜를 고르면 그날의
 * 👥 함께하는 사람 · 🛏 숙소 · 📅 일정 · 💰 경비 · 📝 메모 가 한 화면에 보인다.
 */
export default function TripSchedule({
  user, members, nameOf, infos, events, places, expenses, notes, day, onDay,
  onSaveMember, onSaveEvent, onDeleteEvent, onOpenPlace, onSaveExpense, onDeleteExpense, onAddNote, onToggleNote, onDeleteNote, onOpenMoney,
}) {
  const [editing, setEditing] = useState(null); // { type: 'me' } | { type: 'event', ev } | { type: 'money', x }
  const infoOf = (id) => infos.find((i) => i.userId === id);
  const myInfo = infoOf(user.id);
  const byId = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const presentAll = (d) => members.filter((m) => presentOn(infoOf(m.id), d)).map((m) => m.id);

  const newEvent = (kind, d) => ({
    kind, title: '', people: presentAll(d),
    startAt: `${d}T${kind === 'stay' ? '15:00' : '10:00'}`,
    endAt: kind === 'stay' ? `${TRIP_DAYS[Math.min(TRIP_DAYS.indexOf(d) + 1, TRIP_DAYS.length - 1)]}T11:00` : `${d}T12:00`,
  });
  const edit = (ev) => setEditing({ type: 'event', ev: { ...ev, placeName: byId.get(ev.placeId)?.name } });

  const i = TRIP_DAYS.indexOf(day);
  const last = day === lastDay();
  const here = presentAll(day);
  const nightStays = last ? [] : events.filter((s) => s.kind === 'stay' && s.startAt.slice(0, 10) <= day && day < s.endAt.slice(0, 10));
  const dayFixed = events.filter((e) => e.kind === 'fixed' && e.startAt.slice(0, 10) === day);
  // 도착·떠남은 사람별 여행 정보에서 자동으로 보여 준다
  const moves = members.flatMap((m) => {
    const inf = infoOf(m.id);
    const out = [];
    if (inf?.arriveAt?.startsWith(day)) out.push({ t: hm(inf.arriveAt), text: `${nameOf(m.id)} 도착`, id: m.id, icon: '🛬' });
    if (inf?.leaveAt?.startsWith(day)) out.push({ t: hm(inf.leaveAt), text: `${nameOf(m.id)} 떠남`, id: m.id, icon: '🛫' });
    return out;
  });
  const items = [
    ...moves.map((x) => ({ key: x.icon + x.id, at: x.t, node: <div className="trip-move">{x.icon} {x.t} {x.text}</div> })),
    ...dayFixed.map((e) => ({
      key: e.id, at: hm(e.startAt),
      node: (
        <button className="trip-event" onClick={() => edit(e)}>
          <span className="trip-event-title">{hm(e.startAt)}~{hm(e.endAt)} {e.title}</span>
          {e.memo && <span className="muted small">{e.memo}</span>}
          <People ids={e.people} members={members} nameOf={nameOf} day={day} infoOf={infoOf} />
        </button>
      ),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const load = dayFixed.find((e) => e.dayLoad)?.dayLoad;
  const dayMoney = expenses.filter((x) => x.day === day);
  const dayNotes = notes.filter((n) => n.day === day);
  const notPresent = members.filter((m) => !here.includes(m.id));

  return (
    <>
      <section className={`card stack trip-me ${myInfo?.arriveAt ? '' : 'todo'}`}>
        <div className="trip-card-head">
          <div>
            <h3>내 여행 정보</h3>
            <div className="muted small">
              {nameOf(user.id)} · {myInfo?.arriveAt ? `${md(myInfo.arriveAt)} ${hm(myInfo.arriveAt)} 도착 ~ ${md(myInfo.leaveAt)} ${hm(myInfo.leaveAt)} 떠남` : '여행 이름과 날짜를 정해 주세요'}
            </div>
          </div>
          <button className="btn small" onClick={() => setEditing({ type: 'me' })}>{myInfo ? '고치기' : '정하기'}</button>
        </div>
      </section>

      {/* 날짜 고르기: 가로로 넘긴다 */}
      <div className="trip-days chips-scroll">
        {TRIP_DAYS.map((d, k) => {
          const has = events.some((e) => e.kind === 'fixed' && e.startAt.startsWith(d)) || expenses.some((x) => x.day === d) || notes.some((n) => n.day === d);
          return (
            <button key={d} className={`trip-day-chip ${d === day ? 'on' : ''}`} onClick={() => onDay(d)}>
              <small>{k + 1}일차</small>
              <b>{dayLabel(d)}</b>
              {has && <i className="trip-day-dot" />}
            </button>
          );
        })}
      </div>

      <section className="card stack trip-day">
        <div className="trip-card-head">
          <h3>{dayLabel(day)} <span className="muted small">{i + 1}일차</span></h3>
          <span className="muted small">👥 {here.length}명</span>
        </div>
        <People ids={here} members={members} nameOf={nameOf} />
        {notPresent.length > 0 && <div className="muted small">이날 없음: {notPresent.map((m) => nameOf(m.id)).join(', ')}</div>}
      </section>

      <section className="card stack">
        <h3>🛏 숙소</h3>
        {last ? (
          <p className="muted small">마지막 날이라 숙소가 없어요.</p>
        ) : nightStays.length ? (
          <>
            {nightStays.map((s) => (
              <button key={s.id} className="trip-event stay" onClick={() => edit(s)}>
                <span className="trip-event-title">{s.title} <span className="muted small">{md(s.startAt)} ~ {md(s.endAt)}</span></span>
                {s.memo && <span className="muted small">{s.memo}</span>}
                <People ids={s.people} members={members} nameOf={nameOf} onlyListed />
              </button>
            ))}
            <button className="link small left" onClick={() => setEditing({ type: 'event', ev: newEvent('stay', day) })}>+ 숙소 따로 (다른 사람이 다른 곳에서 잘 때)</button>
          </>
        ) : (
          <button className="trip-event stay todo" onClick={() => setEditing({ type: 'event', ev: newEvent('stay', day) })}>
            <span>이날 밤 숙소를 정해 주세요</span><span className="chip on">정하기</span>
          </button>
        )}
      </section>

      <section className="card stack">
        <div className="trip-card-head">
          <h3>📅 일정</h3>
          <button className="btn small" onClick={() => setEditing({ type: 'event', ev: newEvent('fixed', day) })}>+ 일정</button>
        </div>
        {items.length === 0 && <p className="muted small">아직 일정이 없어요. 비행기·렌터카 같은 이동도 일정으로 넣어요.</p>}
        {items.map((x) => <div key={x.key}>{x.node}</div>)}
        {load && <div className="muted small">그날 남은 시간: {DAY_LOAD[load]}</div>}
        {dayFixed.some((e) => e.lat) && (
          <button className="link small left" onClick={() => onOpenPlace(dayFixed.find((e) => e.lat))}>🗺 지도에서 보기</button>
        )}
      </section>

      <section className="card stack">
        <div className="trip-card-head">
          <h3>💰 경비 {dayMoney.length > 0 && <span className="muted small">{won(dayMoney.reduce((s, x) => s + x.amount, 0))}</span>}</h3>
          <button className="btn small" onClick={() => setEditing({ type: 'money', x: { day } })}>+ 경비</button>
        </div>
        {dayMoney.length === 0 && <p className="muted small">이날 쓴 돈을 넣으면 💰 정산 탭에서 누가 누구에게 얼마 보낼지 계산해요.</p>}
        {dayMoney.map((x) => <ExpenseRow key={x.id} x={x} nameOf={nameOf} onClick={() => setEditing({ type: 'money', x })} />)}
        {expenses.length > 0 && <button className="link small left" onClick={onOpenMoney}>전체 정산 보기 ›</button>}
      </section>

      <section className="card stack">
        <h3>📝 메모 · 준비물</h3>
        <DayNotes
          notes={dayNotes}
          onAdd={(body) => onAddNote(day, body)} onToggle={onToggleNote} onDelete={onDeleteNote}
        />
      </section>

      <div className="trip-day-nav">
        <button className="btn small" disabled={i <= 0} onClick={() => onDay(TRIP_DAYS[i - 1])}>‹ 전날</button>
        <button className="btn small" disabled={last} onClick={() => onDay(TRIP_DAYS[i + 1])}>다음 날 ›</button>
      </div>

      {editing?.type === 'me' && (
        <MemberEditor me={user} myInfo={myInfo} members={members} nameOf={nameOf} infoOf={infoOf} onSave={onSaveMember} onClose={() => setEditing(null)} />
      )}
      {editing?.type === 'event' && (
        <EventEditor
          initial={editing.ev} places={places} members={members} nameOf={nameOf} infoOf={infoOf}
          onSave={onSaveEvent} onDelete={onDeleteEvent} onClose={() => setEditing(null)}
        />
      )}
      {editing?.type === 'money' && (
        <ExpenseEditor
          initial={editing.x} me={user.id} members={members} nameOf={nameOf} infoOf={infoOf}
          onSave={onSaveExpense} onDelete={onDeleteExpense} onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
