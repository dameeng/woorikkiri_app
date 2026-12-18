-- =====================================================================
-- 019. 여행방 하루별 화면: 💰 경비 · 📝 메모(체크리스트)
--   - trip_expenses: 그날 쓴 돈. 누가 냈는지(payer), 누구 몫인지(people, 똑같이 나눔)
--     정산(누가 누구에게 얼마)은 화면에서 계산한다
--   - trip_notes: 그날 메모·준비물 (체크하면 done)
--   - 둘 다 여행방 사람 누구나 보고·추가·고치고·지운다 (일정과 같은 규칙)
--   - 날짜는 여행 날짜 안이어야 하고, 낸 사람·나눌 사람은 여행방 사람이어야 한다
-- =====================================================================
create table if not exists public.trip_expenses (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips(id) on delete cascade,
  day         date not null,
  title       text not null check (char_length(title) between 1 and 40),
  amount      integer not null check (amount between 1 and 100000000),
  payer       uuid references public.profiles(id) on delete set null,
  people      uuid[] not null check (cardinality(people) between 1 and 50),
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists trip_expenses_trip on public.trip_expenses (trip_id, day);

create table if not exists public.trip_notes (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips(id) on delete cascade,
  day         date not null,
  body        text not null check (char_length(body) between 1 and 100),
  done        boolean not null default false,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists trip_notes_trip on public.trip_notes (trip_id, day, created_at);

grant select, insert, update, delete on public.trip_expenses to authenticated;
grant select, insert, delete on public.trip_notes to authenticated;
grant update (body, done) on public.trip_notes to authenticated;
alter table public.trip_expenses enable row level security;
alter table public.trip_notes enable row level security;

drop policy if exists "여행 경비 조회" on public.trip_expenses;
create policy "여행 경비 조회" on public.trip_expenses for select to authenticated
  using (public.is_trip_member(trip_id));
drop policy if exists "여행 경비 추가" on public.trip_expenses;
create policy "여행 경비 추가" on public.trip_expenses for insert to authenticated
  with check (public.is_trip_member(trip_id) and created_by = auth.uid());
drop policy if exists "여행 경비 수정" on public.trip_expenses;
create policy "여행 경비 수정" on public.trip_expenses for update to authenticated
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
drop policy if exists "여행 경비 삭제" on public.trip_expenses;
create policy "여행 경비 삭제" on public.trip_expenses for delete to authenticated
  using (public.is_trip_member(trip_id));

drop policy if exists "여행 메모 조회" on public.trip_notes;
create policy "여행 메모 조회" on public.trip_notes for select to authenticated
  using (public.is_trip_member(trip_id));
drop policy if exists "여행 메모 추가" on public.trip_notes;
create policy "여행 메모 추가" on public.trip_notes for insert to authenticated
  with check (public.is_trip_member(trip_id) and created_by = auth.uid());
drop policy if exists "여행 메모 수정" on public.trip_notes;
create policy "여행 메모 수정" on public.trip_notes for update to authenticated
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
drop policy if exists "여행 메모 삭제" on public.trip_notes;
create policy "여행 메모 삭제" on public.trip_notes for delete to authenticated
  using (public.is_trip_member(trip_id));

-- 날짜는 여행 날짜 안, 낸 사람·새로 넣은 사람은 여행방 사람 (이미 있던 사람은 나갔어도 그대로 둔다)
create or replace function public.check_trip_day_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.trips;
begin
  select * into t from public.trips where id = new.trip_id;
  if t.start_date is not null and (new.day < t.start_date or new.day > t.end_date) then
    raise exception '여행 날짜 안에서만 넣을 수 있어요';
  end if;
  if tg_table_name = 'trip_expenses' then
    if new.payer is not null and (tg_op = 'INSERT' or new.payer is distinct from old.payer)
       and not exists (select 1 from public.trip_members m where m.trip_id = new.trip_id and m.user_id = new.payer) then
      raise exception '낸 사람은 여행방 사람이어야 해요';
    end if;
    if exists (
      select 1 from unnest(new.people) u
      where (tg_op = 'INSERT' or not (u = any(old.people)))
        and not exists (select 1 from public.trip_members m where m.trip_id = new.trip_id and m.user_id = u)
    ) then
      raise exception '여행방 사람만 나눌 수 있어요';
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists check_trip_expense on public.trip_expenses;
create trigger check_trip_expense before insert or update on public.trip_expenses
  for each row execute function public.check_trip_day_row();
drop trigger if exists check_trip_note on public.trip_notes;
create trigger check_trip_note before insert or update on public.trip_notes
  for each row execute function public.check_trip_day_row();
revoke execute on function public.check_trip_day_row() from public, anon, authenticated;
