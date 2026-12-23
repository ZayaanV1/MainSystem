-- =============================================================================
-- 0064_connected_apps_cannot_delete.sql — a connected app cannot delete
-- planner items, or write the record of what it changed.
--
-- Left open by 0061 and noted on 17 Dec 2026. The consent page tells the user a
-- connected app cannot delete anything, and functions/mcp offers it no delete
-- tool, but its token is an ordinary access token for the account. Called
-- straight against the REST API it could delete work, events, courses, steps,
-- the checklist, goals and the inbox, because each table's permissive policy
-- is only auth.uid() = user_id.
--
-- It could also write connector_changes itself. That table is the undo log the
-- app shows under Settings, Connected apps, and Abood's "undo that" runs it
-- with the service role. A forged row saying "I added this assignment" would
-- have the user's own undo delete a real one.
--
-- Both are refused here for a token carrying client_id, and only for one. The
-- app's own session is untouched. functions/mcp now writes its change records,
-- its rollbacks and its undos with the service role, scoped to the signed-in
-- account (ConnectorCtx.admin), so every tool still works.
--
-- Still allowed for a connected app, on purpose:
--   - checklist_completions: unticking a checklist item deletes its completion;
--   - planned_blocks: Autoplan replaces the plan's blocks on every replan;
--   - deferrals: undoing a move removes the deferral the move wrote.
-- Each is either the user's own tick or something the plan rebuilds.
--
-- Restrictive policies are ANDed with the permissive ones, so none of those is
-- rewritten.
--
-- Release order matters: deploy functions/mcp first, then apply this. The mcp
-- function deployed before this change records with the app's token, and every
-- connected-app write would fail once this is live.
-- =============================================================================

-- 1. The undo log. Reading stays open (the connector's undo tool reads it).
drop policy if exists "connected apps cannot record changes" on public.connector_changes;
create policy "connected apps cannot record changes" on public.connector_changes
  as restrictive for insert to authenticated with check (not public.is_connected_app());

drop policy if exists "connected apps cannot rewrite changes" on public.connector_changes;
create policy "connected apps cannot rewrite changes" on public.connector_changes
  as restrictive for update to authenticated
  using (not public.is_connected_app()) with check (not public.is_connected_app());

-- 2. Planner items.
drop policy if exists "connected apps cannot delete" on public.assignments;
create policy "connected apps cannot delete" on public.assignments
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.assignment_files;
create policy "connected apps cannot delete" on public.assignment_files
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.assignment_series;
create policy "connected apps cannot delete" on public.assignment_series
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.calendar_feeds;
create policy "connected apps cannot delete" on public.calendar_feeds
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.checklist_items;
create policy "connected apps cannot delete" on public.checklist_items
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.class_series;
create policy "connected apps cannot delete" on public.class_series
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.course_pages;
create policy "connected apps cannot delete" on public.course_pages
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.courses;
create policy "connected apps cannot delete" on public.courses
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.daily_summaries;
create policy "connected apps cannot delete" on public.daily_summaries
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.events;
create policy "connected apps cannot delete" on public.events
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.goals;
create policy "connected apps cannot delete" on public.goals
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.inbox_items;
create policy "connected apps cannot delete" on public.inbox_items
  as restrictive for delete to authenticated using (not public.is_connected_app());

drop policy if exists "connected apps cannot delete" on public.subtasks;
create policy "connected apps cannot delete" on public.subtasks
  as restrictive for delete to authenticated using (not public.is_connected_app());
