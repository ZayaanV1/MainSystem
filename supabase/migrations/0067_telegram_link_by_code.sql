-- =============================================================================
-- 0067 — A Telegram chat belongs to an account only through a link code.
--
-- The bot finds whose message it is by chat id alone (functions/telegram,
-- accountFor). Until now any signed-in account could write its own
-- notification_channels row with any config through the REST API, so it could
-- claim someone else's Telegram id: that person's messages to the bot could
-- be answered from, and saved into, the claiming account, and the claimer's
-- digests and reminders went to their chat. Re-linking deleted the false row,
-- but nothing stopped it being written again (Dec 2026 review).
--
-- Nothing in the app writes this table; the webhook does, with the service
-- role, after a code is redeemed. So:
--   1. the client roles lose INSERT and UPDATE on it (reading it, and deleting
--      one's own row to unlink, stay allowed);
--   2. a chat id that more than one account claims today is let go by all of
--      them, because there is no telling which claim is real: the owner links
--      again with a fresh code, which takes a minute;
--   3. one chat id can be linked to one account at most, enforced by an index,
--      so the lookup can never pick between two.
-- =============================================================================

revoke insert, update on public.notification_channels from authenticated, anon;

delete from public.notification_channels c
where c.kind = 'telegram'
  and c.config ? 'chat_id'
  and exists (
    select 1 from public.notification_channels o
    where o.kind = 'telegram'
      and o.config->>'chat_id' = c.config->>'chat_id'
      and o.user_id <> c.user_id
  );

create unique index if not exists notification_channels_telegram_chat
  on public.notification_channels ((config->>'chat_id'))
  where kind = 'telegram';
