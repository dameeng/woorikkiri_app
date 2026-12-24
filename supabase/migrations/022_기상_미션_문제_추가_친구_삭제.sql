-- =====================================================================
-- 022 기상 미션: 인증 문제 추가, 친구 기능 삭제 (2026-12-25)
--   - 인증 방법에 ⌨️ 따라 쓰기(typing), 🟦 3x3 순서 기억(memory) 추가
--   - 난이도(level: 쉬움·보통·어려움)와 암산 문제 수(math_count: 3·5·10) 추가
--   - 깨워 줄 친구·👊 깨우기·친구에게 가는 알림을 모두 없앤다 (표·함수·알림 종류 삭제)
--     늦잠 알림은 나에게만 간다
-- SQL Editor 에 붙여넣고 한 번 실행하세요.
-- =====================================================================

-- ---------- 친구 기능 지우기 ----------
drop trigger if exists trg_notify_wake_done on public.wake_logs;
drop function if exists public.notify_wake_done();
drop function if exists public.wake_poke(uuid);
drop function if exists public.wake_candidates();

drop policy if exists "기상 설정 조회" on public.wake_settings;
create policy "기상 설정 조회" on public.wake_settings for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "기상 기록 조회" on public.wake_logs;
create policy "기상 기록 조회" on public.wake_logs for select to authenticated
  using (user_id = auth.uid());

drop table if exists public.wake_buddies;                 -- 트리거 trg_check_wake_buddy 도 같이 지워진다
drop function if exists public.check_wake_buddy();
drop function if exists public.is_wake_buddy(uuid);
drop function if exists public.shares_room(uuid, uuid);

delete from public.notifications where kind in ('wake_poke', 'wake_done');
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('start', 'done', 'comment', 'wake_late'));

-- ---------- 인증 방법·난이도 ----------
alter table public.wake_settings drop constraint if exists wake_settings_method_check;
alter table public.wake_settings add constraint wake_settings_method_check
  check (method in ('photo', 'math', 'typing', 'memory'));
alter table public.wake_settings alter column method set default 'math';
alter table public.wake_settings add column if not exists level text not null default 'normal'
  check (level in ('easy', 'normal', 'hard'));
alter table public.wake_settings add column if not exists math_count smallint not null default 3
  check (math_count in (3, 5, 10));

alter table public.wake_logs drop constraint if exists wake_logs_method_check;
alter table public.wake_logs add constraint wake_logs_method_check
  check (method in ('photo', 'math', 'typing', 'memory'));

create or replace function public.wake_checkin(p_method text)
returns public.wake_logs language plpgsql security definer set search_path = '' as $$
declare s public.wake_settings; v_now timestamp; v_day date; v_goal timestamp; r public.wake_logs;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  if p_method not in ('photo', 'math', 'typing', 'memory') then raise exception '인증 방법이 올바르지 않아요'; end if;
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

-- ---------- 1분마다: 인증 마감이 지났는데 소식이 없으면 나에게만 알림 ----------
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

  insert into public.notifications (recipient, actor, kind, body)
  select s.user_id, null, 'wake_late',
         format('⏰ 인증 시간이 지났어요! 지금 일어나서 인증하세요 (목표 %s)', to_char(s.wake_time, 'HH24:MI'))
    from public.wake_settings s where s.user_id = any (v_late);
end $$;

revoke execute on function public.wake_check() from public, anon, authenticated;
revoke execute on function public.wake_checkin(text) from public, anon;
grant execute on function public.wake_checkin(text) to authenticated;
