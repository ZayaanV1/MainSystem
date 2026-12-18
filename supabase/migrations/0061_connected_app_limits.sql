-- =============================================================================
-- 0061_connected_app_limits.sql — what a connected app's token cannot do.
--
-- Found by the 13 Dec 2026 audit and confirmed against the code on 17 Dec.
--
-- A connected app (Claude, any MCP client) signs in through Supabase's OAuth
-- server and gets an ordinary access token for the account, told apart only by
-- a client_id claim. functions/mcp hands it a limited set of tools, but the
-- token itself works against the REST API like the app's own session. So the
-- limits the consent page promises were held only by the tools, and an app
-- holding the token could, directly:
--
--   - call delete_own_account() and wipe the account;
--   - read memory_facts and chat_messages (Abood's memory and conversation)
--     whether or not the account had switched on sharing Abood (0054), and
--     switch that sharing on itself, since app_settings is updatable;
--   - write a chat_messages row shaped like a proposal from Abood, which the
--     account's next "yes" would run with the service role;
--   - make a Telegram link code, or a new iMessage bridge key, or add a
--     notification channel or push endpoint, and so become a door to Abood
--     (and from there to his memory and the account's Gmail) or a place the
--     digests are sent;
--   - change the account's AI keys, share key or calendar token.
--
-- Each is refused here for a token carrying client_id, and only for one. The
-- app's own session has no such claim and is untouched, as are the service
-- role (the edge functions) and the definer functions the connector's own
-- tools use (connector_remember, connector_text_me), which check the switch
-- themselves.
--
-- Restrictive policies are ANDed with the existing permissive ones, so none of
-- those needs rewriting and nothing that the app does today changes.
-- =============================================================================

-- True when the caller's token was issued to a connected app. SECURITY
-- INVOKER and no arguments: it reads only the caller's own JWT.
create or replace function public.is_connected_app()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'client_id', '') <> ''
$$;

comment on function public.is_connected_app() is
  'True when the caller''s access token was issued to a connected app (it '
  'carries a client_id claim). Used by policies to keep such tokens to what '
  'the consent page offers.';

-- May the caller read Abood's memory and conversation? The app always may; a
-- connected app only when the account has switched on sharing Abood. Definer
-- so it can read share_abood for the caller's own row and no other.
create or replace function public.may_read_abood()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not public.is_connected_app()
      or coalesce((select share_abood from public.app_settings where user_id = auth.uid()), false)
$$;

revoke all on function public.is_connected_app() from public, anon;
revoke all on function public.may_read_abood() from public, anon;
grant execute on function public.is_connected_app() to authenticated;
grant execute on function public.may_read_abood() to authenticated;

-- -----------------------------------------------------------------------------
-- 1. Deleting the account. Same body as 0024, plus the refusal.
-- -----------------------------------------------------------------------------
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'not authenticated';
  end if;
  -- Leaving is the account holder's own act, in the app. A connected app
  -- was told on the consent page that it cannot delete.
  if public.is_connected_app() then
    raise exception 'a connected app cannot delete the account';
  end if;

  delete from auth.users where id = caller;
end;
$$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Keys that make a new door to Abood. Same bodies as 0034 and 0058.
-- -----------------------------------------------------------------------------
create or replace function public.issue_bridge_token()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  caller uuid := auth.uid();
  token text;
begin
  if caller is null then
    raise exception 'not authenticated';
  end if;
  -- A bridge key lets its holder collect the account's texts from Abood.
  if public.is_connected_app() then
    raise exception 'a connected app cannot issue a bridge key';
  end if;

  token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  insert into public.imessage_bridges (user_id, token_hash)
  values (caller, encode(sha256(convert_to(token, 'UTF8')), 'hex'))
  on conflict (user_id) do update set token_hash = excluded.token_hash;

  return token;
end;
$$;

revoke all on function public.issue_bridge_token() from public, anon;
grant execute on function public.issue_bridge_token() to authenticated;

create or replace function public.issue_share_token()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  caller uuid := auth.uid();
  token text;
begin
  if caller is null then
    raise exception 'not authenticated';
  end if;
  if public.is_connected_app() then
    raise exception 'a connected app cannot issue a share key';
  end if;
  token := replace(replace(replace(encode(extensions.gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=', '');
  update public.app_settings
     set share_token_hash = encode(extensions.digest(token, 'sha256'), 'hex')
   where user_id = caller;
  return token;
end;
$$;

revoke all on function public.issue_share_token() from public, anon;
grant execute on function public.issue_share_token() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Abood's memory and conversation.
-- -----------------------------------------------------------------------------
drop policy if exists "connected apps read memory only when shared" on public.memory_facts;
create policy "connected apps read memory only when shared" on public.memory_facts
  as restrictive for select to authenticated using (public.may_read_abood());

drop policy if exists "connected apps cannot forget memory" on public.memory_facts;
create policy "connected apps cannot forget memory" on public.memory_facts
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps read chat only when shared" on public.chat_messages;
create policy "connected apps read chat only when shared" on public.chat_messages
  as restrictive for select to authenticated using (public.may_read_abood());

-- Writing is refused outright: a row shaped like Abood's proposal would be run
-- by the account's next yes. connector_text_me writes as its definer.
drop policy if exists "connected apps cannot write chat" on public.chat_messages;
create policy "connected apps cannot write chat" on public.chat_messages
  as restrictive for insert to authenticated with check (not public.is_connected_app());
drop policy if exists "connected apps cannot change chat" on public.chat_messages;
create policy "connected apps cannot change chat" on public.chat_messages
  as restrictive for update to authenticated using (not public.is_connected_app()) with check (not public.is_connected_app());
drop policy if exists "connected apps cannot delete chat" on public.chat_messages;
create policy "connected apps cannot delete chat" on public.chat_messages
  as restrictive for delete to authenticated using (not public.is_connected_app());

-- -----------------------------------------------------------------------------
-- 4. Doors and destinations: link codes, channels, push endpoints, linked
--    numbers. Reading a channel stays allowed (text_me checks Telegram).
-- -----------------------------------------------------------------------------
drop policy if exists "connected apps cannot make link codes" on public.telegram_link_codes;
create policy "connected apps cannot make link codes" on public.telegram_link_codes
  as restrictive for insert to authenticated with check (not public.is_connected_app());

drop policy if exists "connected apps cannot add channels" on public.notification_channels;
create policy "connected apps cannot add channels" on public.notification_channels
  as restrictive for insert to authenticated with check (not public.is_connected_app());
drop policy if exists "connected apps cannot change channels" on public.notification_channels;
create policy "connected apps cannot change channels" on public.notification_channels
  as restrictive for update to authenticated using (not public.is_connected_app()) with check (not public.is_connected_app());
drop policy if exists "connected apps cannot remove channels" on public.notification_channels;
create policy "connected apps cannot remove channels" on public.notification_channels
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot add push endpoints" on public.push_subscriptions;
create policy "connected apps cannot add push endpoints" on public.push_subscriptions
  as restrictive for insert to authenticated with check (not public.is_connected_app());
drop policy if exists "connected apps cannot change push endpoints" on public.push_subscriptions;
create policy "connected apps cannot change push endpoints" on public.push_subscriptions
  as restrictive for update to authenticated using (not public.is_connected_app()) with check (not public.is_connected_app());
drop policy if exists "connected apps cannot remove push endpoints" on public.push_subscriptions;
create policy "connected apps cannot remove push endpoints" on public.push_subscriptions
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot unlink numbers" on public.imessage_links;
create policy "connected apps cannot unlink numbers" on public.imessage_links
  as restrictive for delete to authenticated using (not public.is_connected_app());

-- -----------------------------------------------------------------------------
-- 5. Settings a connected app must not change. The connector's own tools
--    change plan and digest settings, so the row stays updatable; these
--    columns do not, for a connected app.
-- -----------------------------------------------------------------------------
create or replace function private.guard_connected_app_settings()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.is_connected_app() and (
       new.share_abood      is distinct from old.share_abood
    or new.abood_sensitive  is distinct from old.abood_sensitive
    or new.gemini_api_key   is distinct from old.gemini_api_key
    or new.groq_api_key     is distinct from old.groq_api_key
    or new.share_token_hash is distinct from old.share_token_hash
    or new.ics_token        is distinct from old.ics_token
  ) then
    raise exception 'a connected app cannot change this setting'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_connected_app_settings() from public, anon, authenticated;

drop trigger if exists app_settings_connected_app_guard on public.app_settings;
create trigger app_settings_connected_app_guard
  before update on public.app_settings
  for each row execute function private.guard_connected_app_settings();
