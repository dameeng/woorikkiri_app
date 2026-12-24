-- =====================================================================
-- 023 기상 미션: 알람 여러 개 + 알람마다 켜고 끄기 (2026-12-25)
--   - wake_settings(한 사람에 하나) → wake_alarms(한 사람에 10개까지)
--   - 알람마다 시간·요일·인증 시간·방법·난이도·문제 수·이름·켜기를 따로 정한다
--   - 기록·늦잠 알림도 알람마다 하루 한 번
--   - 지금 쓰던 설정은 첫 번째 알람으로 옮긴다 (만든 날 그대로)
-- SQL Editor 에 붙여넣고 한 번 실행하세요.
-- =====================================================================

-- ---------- 알람 ----------
create table if not exists public.wake_alarms (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  label       text not null default '' check (char_length(label) <= 20),
  wake_time   time not null default '07:00' check (wake_time < '23:00'),
  days        smallint[] not null default '{1,2,3,4,5}'                 -- 0 = 일요일 … 6 = 토요일
              check (days <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(days) between 1 and 7),
  window_min  smallint not null default 10 check (window_min between 5 and 60),
  method      text not null default 'math' check (method in ('photo', 'math', 'typing', 'memory')),
  level       text not null default 'normal' check (level in ('easy', 'normal', 'hard')),
  math_count  smallint not null default 3 check (math_count in (3, 5, 10)),
  enabled     boolean not null default true,
  created_at  timestamptz not null default now(),   -- 이날부터 기록(못 한 날)을 센다
  updated_at  timestamptz not null default now()
);
create index if not exists wake_alarms_user_idx on public.wake_alarms (user_id);

-- 지금 쓰던 설정 → 첫 번째 알람
insert into public.wake_alarms (user_id, wake_time, days, window_min, method, level, math_count, enabled, created_at)
select user_id, wake_time, days, window_min, method, level, math_count, enabled, created_at
  from public.wake_settings
 where not exists (select 1 from public.wake_alarms a where a.user_id = wake_settings.user_id);

-- 한 사람에 10개까지, 주인은 못 바꾼다
create or replace function public.check_wake_alarm()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id then raise exception '알람 주인은 바꿀 수 없어요'; end if;
    new.updated_at := now();
    new.created_at := old.created_at;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('wake_alarms:' || new.user_id::text));
  if (select count(*) from public.wake_alarms where user_id = new.user_id) >= 10 then
    raise exception '알람은 10개까지 만들 수 있어요';
  end if;
  return new;
end $$;
drop trigger if exists trg_check_wake_alarm on public.wake_alarms;
create trigger trg_check_wake_alarm before insert or update on public.wake_alarms
for each row execute function public.check_wake_alarm();

alter table public.wake_alarms enable row level security;
grant select, insert, update, delete on public.wake_alarms to authenticated;
drop policy if exists "내 알람 조회" on public.wake_alarms;
create policy "내 알람 조회" on public.wake_alarms for select to authenticated using (user_id = auth.uid());
drop policy if exists "내 알람 만들기" on public.wake_alarms;
create policy "내 알람 만들기" on public.wake_alarms for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "내 알람 고치기" on public.wake_alarms;
create policy "내 알람 고치기" on public.wake_alarms for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "내 알람 지우기" on public.wake_alarms;
create policy "내 알람 지우기" on public.wake_alarms for delete to authenticated using (user_id = auth.uid());

-- ---------- 기록: 알람마다 하루 한 줄 (알람을 지워도 기록은 남는다) ----------
alter table public.wake_logs drop constraint if exists wake_logs_pkey;
alter table public.wake_logs add column if not exists id bigint generated always as identity primary key;
alter table public.wake_logs add column if not exists alarm_id uuid references public.wake_alarms(id) on delete set null;
create unique index if not exists wake_logs_alarm_day on public.wake_logs (alarm_id, day);
create index if not exists wake_logs_user_day on public.wake_logs (user_id, day);

-- ---------- 늦잠 알림 보낸 기록: 알람마다 하루 한 번 ----------
drop table if exists public.wake_alerts;
create table public.wake_alerts (
  alarm_id uuid not null references public.wake_alarms(id) on delete cascade,
  day      date not null,
  primary key (alarm_id, day)
);
alter table public.wake_alerts enable row level security;
revoke all on public.wake_alerts from anon, authenticated;

-- ---------- 인증: 이 알람의 요일에, 목표 30분 전부터, 알람마다 하루 한 번 ----------
drop function if exists public.wake_checkin(text);
create or replace function public.wake_checkin(p_alarm uuid, p_method text)
returns public.wake_logs language plpgsql security definer set search_path = '' as $$
declare a public.wake_alarms; v_now timestamp; v_day date; v_goal timestamp; r public.wake_logs;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  if p_method not in ('photo', 'math', 'typing', 'memory') then raise exception '인증 방법이 올바르지 않아요'; end if;
  select * into a from public.wake_alarms where id = p_alarm and user_id = auth.uid();
  if a.id is null then raise exception '알람을 찾을 수 없어요'; end if;
  if not a.enabled then raise exception '꺼진 알람이에요'; end if;
  v_now := now() at time zone 'Asia/Seoul';
  v_day := v_now::date;
  if not (extract(dow from v_now)::smallint = any (a.days)) then raise exception '오늘은 이 알람이 쉬는 날이에요'; end if;
  v_goal := v_day + a.wake_time;
  if v_now < v_goal - interval '30 minutes' then
    raise exception '아직 일러요. % 부터 인증할 수 있어요', to_char(v_goal - interval '30 minutes', 'HH24:MI');
  end if;
  insert into public.wake_logs (user_id, alarm_id, day, goal, woke_at, late_min, method)
  values (auth.uid(), a.id, v_day, a.wake_time, now(),
          greatest(0, ceil(extract(epoch from v_now - (v_goal + make_interval(mins => a.window_min))) / 60))::int,
          p_method)
  on conflict (alarm_id, day) do nothing
  returning * into r;
  if r.id is null then raise exception '이 알람은 오늘 벌써 인증했어요'; end if;
  return r;
end $$;

-- ---------- 1분마다: 알람 마감이 지났는데 인증이 없으면 나에게 알림 (알람마다 하루 한 번) ----------
create or replace function public.wake_check()
returns void language plpgsql security definer set search_path = '' as $$
declare v_now timestamp := now() at time zone 'Asia/Seoul'; v_late uuid[];
begin
  delete from public.wake_alerts where day < (v_now::date - 7);
  with late as (
    insert into public.wake_alerts (alarm_id, day)
    select a.id, v_now::date from public.wake_alarms a
     where a.enabled
       and extract(dow from v_now)::smallint = any (a.days)
       and v_now >= v_now::date + a.wake_time + make_interval(mins => a.window_min)
       and v_now <  v_now::date + a.wake_time + make_interval(mins => a.window_min) + interval '30 minutes'
       and not exists (select 1 from public.wake_logs l where l.alarm_id = a.id and l.day = v_now::date)
    on conflict do nothing
    returning alarm_id
  )
  select array_agg(alarm_id) into v_late from late;
  if v_late is null then return; end if;     -- 알림이 없으면 푸시도 부르지 않는다

  insert into public.notifications (recipient, actor, kind, body)
  select a.user_id, null, 'wake_late',
         format('⏰ %s 알람 인증 시간이 지났어요! 지금 일어나서 인증하세요%s',
                to_char(a.wake_time, 'HH24:MI'), case when a.label <> '' then ' (' || a.label || ')' else '' end)
    from public.wake_alarms a where a.id = any (v_late);
end $$;

revoke execute on function public.wake_checkin(uuid, text) from public, anon;
grant execute on function public.wake_checkin(uuid, text) to authenticated;
revoke execute on function public.wake_check(), public.check_wake_alarm() from public, anon, authenticated;

-- ---------- 예전 설정 표 지우기 ----------
drop table if exists public.wake_settings;          -- 트리거 trg_touch_wake_settings 도 같이 지워진다
drop function if exists public.touch_wake_settings();
