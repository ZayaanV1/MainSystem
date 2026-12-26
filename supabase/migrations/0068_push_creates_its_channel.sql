-- =============================================================================
-- 0068 — Turning push on gives the account somewhere to deliver to.
--
-- The app saves a device in push_subscriptions, but delivery goes through
-- notification_channels, and nothing ever wrote a webpush row there. An
-- account that turned push on got no digest and no reminder, with no error.
-- Since 0067 the app cannot write that table, so the database does it:
--   1. at most one webpush channel per account;
--   2. a new device creates that channel, ahead of Telegram (20), or revives
--      it. Delivery retires the channel and deletes the devices once every one
--      of them has expired, so a reinstalled app always arrives as an insert;
--   3. accounts that already have a device get the channel they are missing.
--
-- security definer because the client role may not write channels. The account
-- is the device row's own, which row-level security has already checked.
-- =============================================================================

create unique index if not exists notification_channels_one_webpush
  on public.notification_channels (user_id)
  where kind = 'webpush';

create or replace function public.push_device_opens_channel() returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into notification_channels (user_id, kind, priority)
  values (new.user_id, 'webpush', 10)
  on conflict (user_id) where kind = 'webpush'
  do update set failed_at = null, failure_reason = null;
  return null;
end
$$;

revoke execute on function public.push_device_opens_channel() from public, anon, authenticated;

drop trigger if exists push_subscriptions_open_channel on public.push_subscriptions;
create trigger push_subscriptions_open_channel
  after insert on public.push_subscriptions
  for each row execute function public.push_device_opens_channel();

insert into public.notification_channels (user_id, kind, priority)
select distinct user_id, 'webpush'::public.channel_kind, 10
from public.push_subscriptions
on conflict (user_id) where kind = 'webpush'
do update set failed_at = null, failure_reason = null;
