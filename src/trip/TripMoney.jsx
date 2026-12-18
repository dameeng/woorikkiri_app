// =====================================================================
// 💰 경비와 정산
//   - ExpenseEditor: 경비 넣기·고치기 창 (하루별 탭과 정산 탭에서 같이 쓴다)
//   - settle(): 누가 얼마 냈고 얼마 써야 했는지 → "누가 누구에게 얼마" 보내면 되는지
//   - TripMoney: 💰 정산 탭
// 경비는 고른 사람끼리 똑같이 나눈다. 1원 단위로 안 나눠떨어지면 앞사람부터 1원씩 더 낸다.
// =====================================================================
import { useMemo, useState } from 'react';
import { TRIP_DAYS, dayLabel, defaultDay, presentOn } from './common';

export const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;

/** 경비 하나를 사람별 몫으로 나누기 → Map(사람 id → 몫) */
function shares(x) {
  const n = x.people.length;
  const base = Math.floor(x.amount / n);
  let rest = x.amount - base * n;
  return new Map(x.people.map((id) => [id, base + (rest-- > 0 ? 1 : 0)]));
}

/** 정산: 사람별 낸 돈·쓸 몫·차이, 그리고 보낼 돈 목록 */
export function settle(expenses) {
  const paid = new Map();
  const owe = new Map();
  const add = (m, id, v) => m.set(id, (m.get(id) || 0) + v);
  for (const x of expenses) {
    if (!x.payer || !x.people.length) continue; // 낸 사람이 탈퇴해서 모르면 빼고 계산
    add(paid, x.payer, x.amount);
    shares(x).forEach((v, id) => add(owe, id, v));
  }
  const ids = [...new Set([...paid.keys(), ...owe.keys()])];
  const rows = ids.map((id) => ({ id, paid: paid.get(id) || 0, owe: owe.get(id) || 0, diff: (paid.get(id) || 0) - (owe.get(id) || 0) }));
  // 많이 받아야 하는 사람과 많이 보내야 하는 사람부터 짝지어 보낼 횟수를 줄인다
  const get = rows.filter((r) => r.diff > 0).map((r) => ({ id: r.id, v: r.diff })).sort((a, b) => b.v - a.v);
  const give = rows.filter((r) => r.diff < 0).map((r) => ({ id: r.id, v: -r.diff })).sort((a, b) => b.v - a.v);
  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < give.length && j < get.length) {
    const v = Math.min(give[i].v, get[j].v);
    if (v > 0) transfers.push({ from: give[i].id, to: get[j].id, amount: v });
    give[i].v -= v;
    get[j].v -= v;
    if (give[i].v === 0) i++;
    if (get[j].v === 0) j++;
  }
  return { rows, transfers, total: expenses.reduce((s, x) => s + x.amount, 0) };
}

/** 경비 넣기·고치기 창 */
export function ExpenseEditor({ initial, me, members, nameOf, infoOf, onSave, onDelete, onClose }) {
  const [title, setTitle] = useState(initial.title || '');
  const [amount, setAmount] = useState(initial.amount ? String(initial.amount) : '');
  const [day, setDay] = useState(initial.day);
  const [payer, setPayer] = useState(initial.payer || me);
  const [people, setPeople] = useState(
    initial.people || members.filter((m) => presentOn(infoOf(m.id), initial.day)).map((m) => m.id)
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(amount.replace(/[^0-9]/g, '')) || 0;
  const toggle = (id) => { setPeople((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id])); setError(''); };

  const save = async () => {
    if (!title.trim()) return setError('어디에 썼는지 적어 주세요');
    if (n < 1) return setError('금액을 넣어 주세요');
    if (n > 100000000) return setError('금액이 너무 커요');
    if (!people.length) return setError('나눌 사람을 한 명 이상 골라 주세요');
    setBusy(true);
    try {
      await onSave({ id: initial.id, day, title: title.trim(), amount: n, payer, people });
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!confirm(`"${initial.title}" 경비를 지울까요?`)) return;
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
    <div className="modal-bg trip-modal" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label="닫기">×</button>
        <h3>💰 경비 {initial.id ? '고치기' : '추가'}</h3>
        <label className="trip-field">
          <span>어디에 썼나요</span>
          <input value={title} maxLength={40} placeholder="예: 렌터카, 흑돼지 저녁" onChange={(e) => { setTitle(e.target.value); setError(''); }} />
        </label>
        <label className="trip-field">
          <span>금액</span>
          <input
            inputMode="numeric" placeholder="예: 86000" value={n ? n.toLocaleString('ko-KR') : amount}
            onChange={(e) => { setAmount(e.target.value.replace(/[^0-9]/g, '')); setError(''); }}
          />
        </label>
        <label className="trip-field">
          <span>날짜</span>
          <select className="trip-select" value={day} onChange={(e) => setDay(e.target.value)}>
            {TRIP_DAYS.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
          </select>
        </label>
        <div className="trip-field">
          <span>낸 사람</span>
          <div className="trip-chips">
            {members.map((m) => (
              <button key={m.id} className={`chip ${payer === m.id ? 'on' : ''}`} onClick={() => setPayer(m.id)}>{nameOf(m.id)}</button>
            ))}
          </div>
        </div>
        <div className="trip-field">
          <span>나눌 사람 {people.length > 0 && n > 0 && <b className="trip-each">1인 {won(n / people.length)}</b>}</span>
          <div className="trip-chips">
            {members.map((m) => (
              <button key={m.id} className={`chip ${people.includes(m.id) ? 'on' : ''}`} onClick={() => toggle(m.id)}>{nameOf(m.id)}</button>
            ))}
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        <button className="btn primary" disabled={busy} onClick={save}>저장</button>
        {initial.id && <button className="link danger-link" disabled={busy} onClick={remove}>지우기</button>}
      </div>
    </div>
  );
}

/** 경비 한 줄 */
export function ExpenseRow({ x, nameOf, onClick, showDay }) {
  return (
    <button className="trip-money-row" onClick={onClick}>
      <span className="trip-row-main">
        <span>{showDay ? <span className="muted small">{dayLabel(x.day)} · </span> : null}{x.title}</span>
        <span className="muted small">{x.payer ? `${nameOf(x.payer)} 냄` : '낸 사람 모름'} · {x.people.length}명이 나눔</span>
      </span>
      <b>{won(x.amount)}</b>
    </button>
  );
}

/** 💰 정산 탭 */
export default function TripMoney({ user, members, nameOf, infoOf, expenses, onSave, onDelete, onOpenDay }) {
  const [editing, setEditing] = useState(null);
  const { rows, transfers, total } = useMemo(() => settle(expenses), [expenses]);
  const me = rows.find((r) => r.id === user.id);
  const byDay = TRIP_DAYS.map((d) => ({ day: d, list: expenses.filter((x) => x.day === d) })).filter((g) => g.list.length);

  return (
    <>
      <section className="card stack">
        <div className="trip-card-head">
          <div>
            <h3>💰 정산</h3>
            <div className="muted small">모두 쓴 돈 <b>{won(total)}</b> · {expenses.length}건</div>
          </div>
          <button className="btn small primary" onClick={() => setEditing({ day: defaultDay() })}>+ 경비</button>
        </div>
        {me && (
          <div className={`trip-my-balance ${me.diff > 0 ? 'get' : me.diff < 0 ? 'give' : ''}`}>
            {me.diff > 0 ? `나는 ${won(me.diff)} 받으면 돼요` : me.diff < 0 ? `나는 ${won(-me.diff)} 보내면 돼요` : '나는 주고받을 돈이 없어요'}
          </div>
        )}
        {expenses.length === 0 && <p className="muted small">아직 경비가 없어요. 📅 하루별 탭이나 위 <b>+ 경비</b>로 넣으면 여기서 자동으로 계산해요.</p>}
      </section>

      {transfers.length > 0 && (
        <section className="card stack">
          <h3>이렇게 보내면 끝나요</h3>
          {transfers.map((t, k) => (
            <div key={k} className={`trip-transfer ${t.from === user.id || t.to === user.id ? 'mine' : ''}`}>
              <span><b>{nameOf(t.from)}</b> → <b>{nameOf(t.to)}</b></span>
              <b>{won(t.amount)}</b>
            </div>
          ))}
        </section>
      )}

      {rows.length > 0 && (
        <section className="card stack">
          <h3>사람별</h3>
          <div className="trip-balance head"><span>이름</span><span>낸 돈</span><span>쓸 몫</span><span>차이</span></div>
          {rows.map((r) => (
            <div key={r.id} className="trip-balance">
              <span>{nameOf(r.id)}</span>
              <span>{won(r.paid)}</span>
              <span>{won(r.owe)}</span>
              <span className={r.diff > 0 ? 'plus' : r.diff < 0 ? 'minus' : ''}>{r.diff > 0 ? '+' : ''}{won(r.diff)}</span>
            </div>
          ))}
        </section>
      )}

      {byDay.map((g) => (
        <section key={g.day} className="card stack">
          <div className="trip-card-head">
            <button className="link" onClick={() => onOpenDay(g.day)}><b>{dayLabel(g.day)}</b> ›</button>
            <span className="muted small">{won(g.list.reduce((s, x) => s + x.amount, 0))}</span>
          </div>
          {g.list.map((x) => <ExpenseRow key={x.id} x={x} nameOf={nameOf} onClick={() => setEditing(x)} />)}
        </section>
      ))}

      {editing && (
        <ExpenseEditor
          initial={editing} me={user.id} members={members} nameOf={nameOf} infoOf={infoOf}
          onSave={onSave} onDelete={onDelete} onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
