import { ToolError } from './mcp.ts';
import { ALL_TOOLS } from './tools.ts';
import { SEARCH_EMAIL } from './gmail.ts';
import type { ToolCall } from './chat.ts';
import type { ConnectorCtx } from './connector.ts';
import { factorFrom } from './autoplan.ts';
import { bookingLines, type BookingBlock, type BookingWork } from './booking.ts';

/**
 * Abood's hands: running the changes he asked for through the shared tools.
 *
 * Saved at once and recorded with Undo, like the connector. Two cases wait
 * for a yes instead, because they are where a misread costs the most: any
 * delete, and more than MAX_UNASKED changes in one reply.
 */

export const MAX_UNASKED = 5;

// deno-lint-ignore no-explicit-any
type Db = any;

/** Abood's tools: the planner's, plus his read-only Gmail search, which the connector never gets. */
export const ABOOD_TOOLS = [...ALL_TOOLS, SEARCH_EMAIL];

const byName = new Map(ABOOD_TOOLS.map((t) => [t.name, t]));

/** Every tool name Abood may use. */
export const TOOL_NAMES = new Set(ABOOD_TOOLS.map((t) => t.name));

/**
 * The menu in the prompt: name, arguments, and the first sentence of what it
 * does. Generated from the tools themselves, so it cannot drift from them.
 * Roughly 900 tokens, so it is only sent when the planner is in play.
 */
export function toolMenu(): string {
  const lines = ABOOD_TOOLS.map((t) => {
    const props = (t.inputSchema.properties ?? {}) as Record<string, unknown>;
    const required = new Set((t.inputSchema.required as string[] | undefined) ?? []);
    const args = Object.keys(props).map((k) => (required.has(k) ? k : `${k}?`)).join(', ');
    const what = t.description.split(/(?<=\.)\s/)[0];
    return `  ${t.name}(${args})${t.readOnly ? ' [read]' : ''} — ${what}`;
  });
  return `TOOLS\n${lines.join('\n')}`;
}

export const isRead = (call: ToolCall) => byName.get(call.tool)?.readOnly === true;

/** A message longer than this is treated as a paste: text the user may not have written. */
export const PASTE_CHARS = 600;

/**
 * Whether the model was shown text other people wrote: a subscribed calendar
 * in the context, or a long paste. Any change it then asks for waits for a yes.
 */
export const outsideTextInFront = (contextText: string, message: string, lookedUp = '') =>
  contextText.includes('from a subscribed calendar') || message.length > PASTE_CHARS || lookedUp.includes('EMAILS (written by other people');

/** Whether these changes wait for a yes. */
export function needsYes(calls: ToolCall[]): boolean {
  return calls.length > MAX_UNASKED || calls.some((c) => byName.get(c.tool)?.destructive);
}

/** A change in words, for the yes question: the tool, and the names of what it touches. */
export function describeCall(call: ToolCall, names: Map<string, string>): string {
  const what = call.tool.replace(/_/g, ' ');
  const about = Object.values(call.args)
    .filter((v): v is string => typeof v === 'string')
    .map((v) => names.get(v))
    .filter(Boolean);
  return about.length ? `${what}: ${about.join(', ')}` : what;
}

export interface RunResult {
  /** What changed, as recorded in the undo log. */
  done: string[];
  /** What could not be done, and why. */
  failed: string[];
  /** Results of read tools, as the model will read them. */
  read: string[];
  /** When study time is booked for work these changes added or touched, from planned_blocks. */
  booked: string[];
}

/** Run calls one after another; one failing does not stop the rest, and says why. */
export async function runCalls(db: Db, userId: string, tz: string, calls: ToolCall[], now = new Date()): Promise<RunResult> {
  const ctx: ConnectorCtx = { db, userId, clientId: 'abood', tz, now };
  const started = new Date(now.getTime() - 1000).toISOString();
  const failed: string[] = [];
  const read: string[] = [];
  for (const call of calls) {
    const t = byName.get(call.tool);
    if (!t) continue;
    try {
      const out = await t.run(call.args, ctx);
      if (t.readOnly) read.push(`${call.tool}: ${out.slice(0, 6000)}`);
    } catch (e) {
      failed.push(e instanceof ToolError ? e.message : `${call.tool.replace(/_/g, ' ')} did not work on the planner side`);
      if (!(e instanceof ToolError)) console.error('abood tool failed', call.tool, e);
    }
  }
  const { data } = await db
    .from('connector_changes')
    .select('summary, target_table, target_id, before')
    .eq('user_id', userId)
    .eq('client_id', 'abood')
    .gte('created_at', started)
    .order('created_at');
  const changes = (data ?? []) as { summary: string; target_table: string; target_id: string; before: unknown }[];
  return { done: changes.map((r) => r.summary), failed, read, booked: await bookedFor(db, userId, tz, changes, now) };
}

/**
 * When the work these changes added or edited is booked. Read back from the
 * plan the tools just wrote, so the reply can never name a time the plan does
 * not hold. A failure here costs the line, never the change.
 */
async function bookedFor(
  db: Db,
  userId: string,
  tz: string,
  changes: { target_table: string; target_id: string; before: unknown }[],
  now: Date,
): Promise<string[]> {
  // A delete records the row under __deleted; there is nothing to book for it.
  const ids = [
    ...new Set(
      changes
        .filter((c) => c.target_table === 'assignments' && !(c.before && typeof c.before === 'object' && '__deleted' in c.before))
        .map((c) => c.target_id),
    ),
  ].slice(0, 10);
  if (!ids.length) return [];
  try {
    const [work, blocks, pairs] = await Promise.all([
      db.from('assignments').select('id, title, effort_minutes, due_at, status').eq('user_id', userId).in('id', ids),
      db
        .from('planned_blocks')
        .select('assignment_id, starts_at, minutes, state, done_minutes')
        .eq('user_id', userId)
        .in('assignment_id', ids)
        .in('state', ['planned', 'done'])
        .limit(200),
      db
        .from('assignments')
        .select('effort_minutes, actual_minutes')
        .eq('user_id', userId)
        .eq('status', 'done')
        .not('actual_minutes', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(60),
    ]);
    if (work.error || blocks.error) return [];
    return bookingLines((work.data ?? []) as BookingWork[], (blocks.data ?? []) as BookingBlock[], tz, now, factorFrom(pairs.data ?? []));
  } catch (e) {
    console.error('abood booking line failed', e);
    return [];
  }
}

/** What follows Abood's reply: what actually changed, and what did not. */
export function outcomeText(r: Pick<RunResult, 'done' | 'failed'> & { booked?: string[] }): string {
  const parts: string[] = [];
  if (r.done.length) parts.push(`Changed: ${r.done.join('; ')}. Say "undo" to take it back, or use Settings, Connected apps.`);
  if (r.booked?.length) parts.push(r.booked.join('\n'));
  if (r.failed.length) parts.push(`Not changed: ${r.failed.join(' ')}`);
  return parts.join('\n\n');
}

/** "yes", "do it", "go ahead": an answer to a waiting change, not a new question. */
export function isYes(message: string): boolean {
  return /^(y|ya|yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|confirm|go for it|please do|yes please)[\s.!]*$/i.test(message.trim());
}

export function isNo(message: string): boolean {
  return /^(n|no|nope|nah|cancel|don'?t|stop|leave it)[\s.!]*$/i.test(message.trim());
}

export function isUndo(message: string): boolean {
  return /^(undo|undo (that|it|this)|take (that|it) back|revert( that| it)?)[\s.!]*$/i.test(message.trim());
}

/** The proposal stored on a chat message while it waits for a yes. */
export interface PendingChange {
  kind: 'tools';
  calls: ToolCall[];
  summary: string[];
}

export function asPending(v: unknown): PendingChange | null {
  const p = v as PendingChange | null;
  return p && p.kind === 'tools' && Array.isArray(p.calls) ? p : null;
}
