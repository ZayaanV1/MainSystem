import { describe, it, expect } from 'vitest';
import { record, rollbackInsert, writer, type ConnectorCtx } from '../../supabase/functions/_shared/connector';

interface Step extends Promise<{ error: null }> {
  eq: (k: string, v: unknown) => Step;
}

/** A stand-in client that notes which client each call reached, and how it was filtered. */
function fakeClient(name: string, calls: string[]) {
  return {
    from(table: string) {
      // Each step is awaitable, like a supabase-js query builder.
      const step = (): Step =>
        Object.assign(Promise.resolve({ error: null }), {
          eq: (k: string, v: unknown) => (calls.push(`${name}:eq:${k}=${String(v)}`), step()),
        });
      return {
        insert: () => (calls.push(`${name}:${table}:insert`), step()),
        delete: () => (calls.push(`${name}:${table}:delete`), step()),
      };
    },
  };
}

function ctxWith(admin: boolean, calls: string[]): ConnectorCtx {
  return {
    db: fakeClient('token', calls),
    admin: admin ? fakeClient('service', calls) : undefined,
    userId: 'me',
    clientId: 'claude',
    tz: 'UTC',
    now: new Date('2026-12-22T12:00:00Z'),
  };
}

describe('writes a connected app\'s token is refused (0064)', () => {
  it('records changes through the service client when the request has one', async () => {
    const calls: string[] = [];
    await record(ctxWith(true, calls), 'add_work', 'assignments', 'a1', null, 'Added “Lab”');
    expect(calls).toEqual(['service:connector_changes:insert']);
  });

  it('falls back to the request\'s own client where that is already trusted', async () => {
    const calls: string[] = [];
    const ctx = ctxWith(false, calls);
    expect(writer(ctx)).toBe(ctx.db);
    await record(ctx, 'add_work', 'assignments', 'a1', null, 'Added “Lab”');
    expect(calls).toEqual(['token:connector_changes:insert']);
  });

  it('rolls an insert back on the service client, held to the signed-in account', async () => {
    const calls: string[] = [];
    await rollbackInsert(ctxWith(true, calls), 'assignments', 'a1');
    expect(calls).toEqual(['service:assignments:delete', 'service:eq:user_id=me', 'service:eq:id=a1']);
  });

  it('matches a course page on its course, as the rest of the tools do', async () => {
    const calls: string[] = [];
    await rollbackInsert(ctxWith(true, calls), 'course_pages', 'c1');
    expect(calls).toContain('service:eq:course_id=c1');
  });
});
