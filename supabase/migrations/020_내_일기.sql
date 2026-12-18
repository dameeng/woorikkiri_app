-- =====================================================================
-- 020. 📔 내 일기 (나만 보는 하루 한 편)
--   - diary_entries: 사람마다 하루에 하나 (user_id, day). 기분 이모지(선택) + 글(2000자까지)
--   - 나만 보고 나만 쓴다. 같은 그룹·여행방 친구도, 방장도 못 본다
--   - 미래 날짜에는 못 쓴다 (한국 시간 기준 오늘까지)
--   - 회원 탈퇴하면 프로필과 함께 지워진다 (on delete cascade)
-- =====================================================================
create table if not exists public.diary_entries (
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  day         date not null check (day >= '2000-01-01'),
  mood        text check (mood is null or mood in ('great', 'good', 'soso', 'sad', 'angry')),
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);

grant select, insert, update, delete on public.diary_entries to authenticated;
alter table public.diary_entries enable row level security;

drop policy if exists "내 일기 조회" on public.diary_entries;
create policy "내 일기 조회" on public.diary_entries for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "내 일기 쓰기" on public.diary_entries;
create policy "내 일기 쓰기" on public.diary_entries for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "내 일기 고치기" on public.diary_entries;
create policy "내 일기 고치기" on public.diary_entries for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "내 일기 지우기" on public.diary_entries;
create policy "내 일기 지우기" on public.diary_entries for delete to authenticated
  using (user_id = auth.uid());

-- 미래 날짜 막기 + 고친 시각 기록
create or replace function public.check_diary_entry()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.day > (now() at time zone 'Asia/Seoul')::date then
    raise exception '아직 오지 않은 날에는 일기를 쓸 수 없어요';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists check_diary_entry on public.diary_entries;
create trigger check_diary_entry before insert or update on public.diary_entries
  for each row execute function public.check_diary_entry();
revoke execute on function public.check_diary_entry() from public, anon, authenticated;
