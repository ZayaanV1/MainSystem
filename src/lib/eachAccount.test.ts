import { describe, it, expect, vi } from 'vitest';
import { forEachAccount } from '../../supabase/functions/_shared/eachAccount';

describe('a scheduled pass keeps going past an account that fails', () => {
  it('runs every account, and reports the one that threw', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rows = [{ user_id: 'aaaaaaaa-1' }, { user_id: 'bbbbbbbb-2' }, { user_id: 'cccccccc-3' }];
    const ran: string[] = [];
    const results: unknown[] = [];
    await forEachAccount(rows, 'digest', results, async (row) => {
      if (row.user_id.startsWith('bbbb')) throw new RangeError('Invalid time zone specified: Mars/Olympus');
      ran.push(row.user_id);
    });
    expect(ran).toEqual(['aaaaaaaa-1', 'cccccccc-3']);
    expect(results).toEqual([{ user: 'bbbbbbbb-2', pass: 'digest', error: 'Invalid time zone specified: Mars/Olympus' }]);
    quiet.mockRestore();
  });

  it('adds nothing when every account succeeds', async () => {
    const results: unknown[] = [];
    await forEachAccount([{ user_id: 'a' }], 'weekly', results, async () => {});
    expect(results).toEqual([]);
  });
});
