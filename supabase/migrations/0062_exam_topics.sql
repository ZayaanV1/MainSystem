-- =============================================================================
-- 0062_exam_topics.sql — what an exam covers.
--
-- The exam overlay (src/components/ExamSheet.tsx) lists the topics an exam
-- covers and spreads them over its prep sessions. They are typed by hand and
-- belong to the event, so a list of plain strings is enough: no table, no
-- ordering column, nothing to join. Empty rather than null, so "nobody has
-- listed any" has one spelling.
--
-- RLS is unchanged: the events policy (auth.uid() = user_id) already covers
-- every column of the row.
-- =============================================================================

alter table public.events
  add column if not exists topics text[] not null default '{}';

comment on column public.events.topics is
  'What an exam or presentation covers, typed by the account. Shown in the '
  'exam overlay and spread over its prep sessions.';
