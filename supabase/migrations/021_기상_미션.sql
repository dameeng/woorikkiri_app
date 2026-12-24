-- =====================================================================
-- 021 기상 미션 (2026-12-25)
--   - 내 기상 시간·요일·인증 방법을 정하고, 아침에 앱에서 인증한다 (시각은 서버 기준 한국 시간)
--   - 인증 시간이 지나도 소식이 없으면 나와 내가 고른 친구들에게 알림이 간다 (pg_cron 이 1분마다 확인)
--   - 친구는 "깨우기"로 내 폰에 알림을 보낼 수 있다 (1분에 3번, 하루 30번까지)
--   - 인증하면 친구들에게 "기상 완료" 알림
--   - 사진은 일어났는지 확인하는 데만 쓰고 저장하지 않는다
-- SQL Editor 에 붙여넣고 한 번 실행하세요. (Database → Extensions 에서 pg_cron 을 켜도 됩니다)
-- =====================================================================

create extension if not exists pg_cron;

-- ---------- 내 기상 설정 ----------
create table if not exists public.wake_settings (
  user_id     uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  wake_time   time not null default '07:00' check (wake_time < '23:00'),
  days        smallint[] not null default '{1,2,3,4,5}'                 -- 0 = 일요일 … 6 = 토요일
              check (days <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(days) between 1 and 7),
  window_min  smallint not null default 10 check (window_min between 5 and 60),
  method      text not null default 'photo' check (method in ('photo', 'math')),
  enabled     boolean not null default true,
  created_at  timestamptz not null default now(),   -- 이날부터 기록(못 한 날)을 센다
  updated_at  timestamptz not null default now()
);
alter table public.wake_settings add column if not exists created_at timestamptz not null default now();

-- ---------- 나를 깨워 줄 친구 (미션 그룹·여행방을 같이 쓰는 사람만, 10명까지) ----------
create table if not exists public.wake_buddies (
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  buddy_id    uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, buddy_id),
  check (user_id <> buddy_id)
);
create index if not exists wake_buddies_buddy_idx on public.wake_buddies (buddy_id);

-- ---------- 기상 기록 (하루 한 줄, wake_checkin() 으로만 쓴다) ----------
create table if not exists public.wake_logs (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  day       date not null,
  goal      time not null,                 -- 그날의 목표 시각
  woke_at   timestamptz not null default now(),
  late_min  int not null default 0,        -- 인증 마감(목표 + 인증 시간)보다 늦은 분
  method    text not null check (method in ('photo', 'math')),
  primary key (user_id, day)
);

-- ---------- "아직 안 일어났어요" 알림을 보낸 날 (서버만 씀) ----------
create table if not exists public.wake_alerts (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  day      date not null,
  primary key (user_id, day)
);

-- ---------- 알림 표 넓히기: 방과 상관없는 기상 알림도 담는다 ----------
alter table public.notifications alter column group_id drop not null;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('start', 'done', 'comment', 'wake_late', 'wake_poke', 'wake_done'));
alter table public.push_subscriptions add column if not exists want_wake boolean not null default true;

create or replace function public.push_claim()
returns table (id uuid, kind text, body text, group_id uuid, endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = public as $$
begin
  delete from notifications n where n.created_at < now() - interval '30 days';
  return query
  with claimed as (
    update notifications n set pushed_at = now()
     where n.pushed_at is null
     returning n.id, n.kind, n.body, n.group_id, n.recipient, n.created_at
  )
  select c.id, c.kind, c.body, c.group_id, s.endpoint, s.p256dh, s.auth
    from claimed c
    join push_subscriptions s on s.user_id = c.recipient
   where c.created_at > now() - interval '30 minutes'
     and case c.kind when 'start' then s.want_start when 'done' then s.want_done
                     when 'comment' then s.want_comment else s.want_wake end;
end $$;

-- ---------- 도우미 ----------
-- 두 사람이 미션 그룹이나 여행방을 같이 쓰는지
create or replace function public.shares_room(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members x join public.group_members y on x.group_id = y.group_id
                  where x.user_id = a and y.user_id = b)
      or exists (select 1 from public.trip_members x join public.trip_members y on x.trip_id = y.trip_id
                  where x.user_id = a and y.user_id = b);
$$;

-- 내가 이 사람의 깨워 줄 친구인지
create or replace function public.is_wake_buddy(p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wake_buddies where user_id = p_owner and buddy_id = auth.uid());
$$;

-- 친구 추가 검사: 같은 방 사람만, 10명까지
create or replace function public.check_wake_buddy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.shares_room(new.user_id, new.buddy_id) then
    raise exception '미션 그룹이나 여행방을 같이 쓰는 친구만 고를 수 있어요';
  end if;
  if (select count(*) from public.wake_buddies where user_id = new.user_id) >= 10 then
    raise exception '깨워 줄 친구는 10명까지 고를 수 있어요';
  end if;
  return new;
end $$;
drop trigger if exists trg_check_wake_buddy on public.wake_buddies;
create trigger trg_check_wake_buddy before insert on public.wake_buddies
for each row execute function public.check_wake_buddy();

create or replace function public.touch_wake_settings()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_touch_wake_settings on public.wake_settings;
create trigger trg_touch_wake_settings before update on public.wake_settings
for each row execute function public.touch_wake_settings();

-- ---------- 권한과 RLS ----------
alter table public.wake_settings enable row level security;
alter table public.wake_buddies  enable row level security;
alter table public.wake_logs     enable row level security;
alter table public.wake_alerts   enable row level security;
revoke all on public.wake_alerts from anon, authenticated;
grant select, insert, update, delete on public.wake_settings to authenticated;
grant select, insert, delete on public.wake_buddies to authenticated;
grant select on public.wake_logs to authenticated;

drop policy if exists "기상 설정 조회" on public.wake_settings;
create policy "기상 설정 조회" on public.wake_settings for select to authenticated
  using (user_id = auth.uid() or public.is_wake_buddy(user_id));
drop policy if exists "내 기상 설정 쓰기" on public.wake_settings;
create policy "내 기상 설정 쓰기" on public.wake_settings for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "내 기상 설정 고치기" on public.wake_settings;
create policy "내 기상 설정 고치기" on public.wake_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "내 기상 설정 지우기" on public.wake_settings;
create policy "내 기상 설정 지우기" on public.wake_settings for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "깨워 줄 친구 조회" on public.wake_buddies;
create policy "깨워 줄 친구 조회" on public.wake_buddies for select to authenticated
  using (user_id = auth.uid() or buddy_id = auth.uid());
drop policy if exists "깨워 줄 친구 고르기" on public.wake_buddies;
create policy "깨워 줄 친구 고르기" on public.wake_buddies for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "깨워 줄 친구 빼기" on public.wake_buddies;     -- 나도, 그 친구도 뺄 수 있다
create policy "깨워 줄 친구 빼기" on public.wake_buddies for delete to authenticated
  using (user_id = auth.uid() or buddy_id = auth.uid());

drop policy if exists "기상 기록 조회" on public.wake_logs;
create policy "기상 기록 조회" on public.wake_logs for select to authenticated
  using (user_id = auth.uid() or public.is_wake_buddy(user_id));

-- ---------- 앱에서 부르는 함수 ----------
-- 일어났어요 인증: 목표 30분 전부터 그날 자정 전까지
create or replace function public.wake_checkin(p_method text)
returns public.wake_logs language plpgsql security definer set search_path = '' as $$
declare s public.wake_settings; v_now timestamp; v_day date; v_goal timestamp; r public.wake_logs;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  if p_method not in ('photo', 'math') then raise exception '인증 방법이 올바르지 않아요'; end if;
  select * into s from public.wake_settings where user_id = auth.uid();
  if s.user_id is null or not s.enabled then raise exception '기상 미션이 꺼져 있어요'; end if;
  v_now := now() at time zone 'Asia/Seoul';
  v_day := v_now::date;
  if not (extract(dow from v_now)::smallint = any (s.days)) then raise exception '오늘은 기상 미션 날이 아니에요'; end if;
  v_goal := v_day + s.wake_time;
  if v_now < v_goal - interval '30 minutes' then
    raise exception '아직 일러요. % 부터 인증할 수 있어요', to_char(v_goal - interval '30 minutes', 'HH24:MI');
  end if;
  insert into public.wake_logs (user_id, day, goal, woke_at, late_min, method)
  values (auth.uid(), v_day, s.wake_time, now(),
          greatest(0, ceil(extract(epoch from v_now - (v_goal + make_interval(mins => s.window_min))) / 60))::int,
          p_method)
  on conflict (user_id, day) do nothing
  returning * into r;
  if r.user_id is null then raise exception '오늘은 벌써 인증했어요'; end if;
  return r;
end $$;

-- 친구 깨우기: 그 친구가 오늘 인증 마감을 넘기고도 아직 안 일어났을 때만
create or replace function public.wake_poke(p_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.wake_settings; v_now timestamp; v_name text;
begin
  if not public.is_wake_buddy(p_owner) then raise exception '이 친구를 깨울 수 없어요'; end if;
  select * into s from public.wake_settings where user_id = p_owner;
  v_now := now() at time zone 'Asia/Seoul';
  if s.user_id is null or not s.enabled or not (extract(dow from v_now)::smallint = any (s.days))
     or v_now < v_now::date + s.wake_time + make_interval(mins => s.window_min) then
    raise exception '아직 깨울 때가 아니에요';
  end if;
  if exists (select 1 from public.wake_logs where user_id = p_owner and day = v_now::date) then
    raise exception '벌써 일어났어요';
  end if;
  if (select count(*) from public.notifications where actor = auth.uid() and recipient = p_owner
        and kind = 'wake_poke' and created_at > now() - interval '1 minute') >= 3 then
    raise exception '잠깐만요, 1분에 3번까지 깨울 수 있어요';
  end if;
  if (select count(*) from public.notifications where actor = auth.uid() and recipient = p_owner
        and kind = 'wake_poke' and created_at > now() - interval '1 day') >= 30 then
    raise exception '오늘은 더 깨울 수 없어요';
  end if;
  select nickname into v_name from public.profiles where id = auth.uid();
  insert into public.notifications (recipient, actor, kind, body)
  values (p_owner, auth.uid(), 'wake_poke', format('👊 %s님이 깨우는 중! 일어나서 인증하세요', v_name));
end $$;

-- 같은 방 사람 목록 (깨워 줄 친구 고르기용)
create or replace function public.wake_candidates()
returns table (id uuid, nickname text) language sql stable security definer set search_path = '' as $$
  select p.id, p.nickname from public.profiles p
   where p.id <> auth.uid() and public.shares_room(auth.uid(), p.id)
   order by p.nickname;
$$;

-- ---------- 인증하면 친구들에게 "기상 완료" ----------
create or replace function public.notify_wake_done()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not exists (select 1 from public.wake_buddies where user_id = new.user_id) then return null; end if;
  select nickname into v_name from public.profiles where id = new.user_id;
  insert into public.notifications (recipient, actor, kind, body)
  select b.buddy_id, new.user_id, 'wake_done',
         format('☀️ %s님 기상 완료 · %s%s', v_name, to_char(new.woke_at at time zone 'Asia/Seoul', 'HH24:MI'),
                case when new.late_min > 0 then format(' (지각 %s분)', new.late_min) else '' end)
    from public.wake_buddies b where b.user_id = new.user_id;
  return null;
end $$;
drop trigger if exists trg_notify_wake_done on public.wake_logs;
create trigger trg_notify_wake_done after insert on public.wake_logs
for each row execute function public.notify_wake_done();

-- ---------- 1분마다: 인증 마감이 지났는데 소식이 없으면 나와 친구들에게 알림 ----------
create or replace function public.wake_check()
returns void language plpgsql security definer set search_path = '' as $$
declare v_now timestamp := now() at time zone 'Asia/Seoul'; v_late uuid[];
begin
  delete from public.wake_alerts where day < (v_now::date - 7);
  with late as (
    insert into public.wake_alerts (user_id, day)
    select s.user_id, v_now::date from public.wake_settings s
     where s.enabled
       and extract(dow from v_now)::smallint = any (s.days)
       and v_now >= v_now::date + s.wake_time + make_interval(mins => s.window_min)
       and v_now <  v_now::date + s.wake_time + make_interval(mins => s.window_min) + interval '30 minutes'
       and not exists (select 1 from public.wake_logs l where l.user_id = s.user_id and l.day = v_now::date)
    on conflict do nothing
    returning user_id
  )
  select array_agg(user_id) into v_late from late;
  if v_late is null then return; end if;     -- 알림이 없으면 푸시도 부르지 않는다

  with info as (
    select p.id user_id, p.nickname, to_char(s.wake_time, 'HH24:MI') goal
      from public.profiles p join public.wake_settings s on s.user_id = p.id
     where p.id = any (v_late)
  )
  insert into public.notifications (recipient, actor, kind, body)
  select i.user_id, null, 'wake_late', format('⏰ 인증 시간이 지났어요! 지금 일어나서 인증하세요 (목표 %s)', i.goal) from info i
  union all
  select b.buddy_id, i.user_id, 'wake_late', format('😴 %s님이 아직 안 일어났어요 (목표 %s). 깨워 주세요!', i.nickname, i.goal)
    from info i join public.wake_buddies b on b.user_id = i.user_id;
end $$;

revoke execute on function public.wake_checkin(text), public.wake_poke(uuid), public.wake_candidates(),
  public.is_wake_buddy(uuid) from public, anon;
grant execute on function public.wake_checkin(text), public.wake_poke(uuid), public.wake_candidates(),
  public.is_wake_buddy(uuid) to authenticated;
-- 다른 사람끼리의 관계를 엿볼 수 없게 shares_room 은 안에서만 쓴다
revoke execute on function public.shares_room(uuid, uuid), public.wake_check(), public.check_wake_buddy(),
  public.notify_wake_done(), public.touch_wake_settings() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'wake-check';
select cron.schedule('wake-check', '* * * * *', 'select public.wake_check()');
