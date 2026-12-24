-- =====================================================================
-- 024 기상 알람: 알람마다 소리 고르기 (2026-12-25)
--   sound: 'system'      휴대폰 기본 알람 소리 (기본값)
--          'app:이름'     우리끼리 전용 소리 (siren·beep·bell·rising·morning)
--          'uri:주소'     휴대폰에 있는 소리 중 고른 것 (안드로이드 앱에서 고름, 그 휴대폰에서만 맞는 주소)
--   sound_name: 고른 소리 이름 (화면 표시용)
-- SQL Editor 에 붙여넣고 한 번 실행하세요.
-- =====================================================================
alter table public.wake_alarms add column if not exists sound text not null default 'system';
alter table public.wake_alarms add column if not exists sound_name text not null default '';
alter table public.wake_alarms drop constraint if exists wake_alarms_sound_check;
alter table public.wake_alarms add constraint wake_alarms_sound_check
  check (char_length(sound) <= 500
         and (sound = 'system' or sound in ('app:siren', 'app:beep', 'app:bell', 'app:rising', 'app:morning') or sound like 'uri:%'));
alter table public.wake_alarms drop constraint if exists wake_alarms_sound_name_check;
alter table public.wake_alarms add constraint wake_alarms_sound_name_check check (char_length(sound_name) <= 100);
