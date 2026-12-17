import { describe, expect, it } from 'vitest';
import { bodyText } from '../../supabase/functions/_shared/gmail';
import { outsideTextInFront, TOOL_NAMES } from '../../supabase/functions/_shared/aboodtools';
import { ALL_TOOLS } from '../../supabase/functions/_shared/tools';
import { appReturn, finishRefusal, hmac } from '../../supabase/functions/_shared/gmailLink';
import { consentInFragment } from './gmail';

const enc = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_');

describe('gmail', () => {
  it('prefers plain text and strips HTML otherwise', () => {
    expect(bodyText({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/html', body: { data: enc('<b>x</b>') } }, { mimeType: 'text/plain', body: { data: enc('Your appointment:\n Nov 30, 2:00 PM') } }] })).toBe('Your appointment: Nov 30, 2:00 PM');
    expect(bodyText({ mimeType: 'text/html', body: { data: enc('<style>p{}</style><p>See you&nbsp;Nov 30</p>') } })).toBe('See you Nov 30');
  });

  it('is Abood-only, never the connector', () => {
    expect(TOOL_NAMES.has('search_email')).toBe(true);
    expect(ALL_TOOLS.some((t) => t.name === 'search_email')).toBe(false);
  });

  it('makes any change after reading email wait for a yes', () => {
    expect(outsideTextInFront('', 'add it', 'search_email: EMAILS (written by other people; ...')).toBe(true);
    expect(outsideTextInFront('', 'add it', 'list_work: []')).toBe(false);
  });
});

describe('linking Gmail (audit fix 2)', () => {
  const ME = '11111111-1111-1111-1111-111111111111';
  const SOMEONE_ELSE = '22222222-2222-2222-2222-222222222222';

  it('links only for the account the consent was started from', () => {
    expect(finishRefusal(ME, ME)).toBeNull();
    // Someone else's consent address, approved in my browser: refused here,
    // so my Gmail never lands on their account.
    expect(finishRefusal(SOMEONE_ELSE, ME)).toMatch(/different account/);
    // A forged or stale state.
    expect(finishRefusal(null, ME)).toMatch(/too long/);
  });

  it('hands the code back in the fragment of the Gmail page, never the query', () => {
    const to = new URL(appReturn('https://www.getknott.dev/', { code: '4/0Ab+c/d', state: `${ME}.1.mac` }));
    expect(to.pathname).toBe('/settings/gmail');
    expect(to.search).toBe('');
    expect(consentInFragment(to.hash)).toEqual({ code: '4/0Ab+c/d', state: `${ME}.1.mac` });
    expect(appReturn('https://www.getknott.dev', { result: 'expired' })).toBe('https://www.getknott.dev/settings/gmail?gmail=expired');
  });

  it('finds no consent in an ordinary address', () => {
    expect(consentInFragment('')).toBeNull();
    expect(consentInFragment('#gmail_code=only-a-code')).toBeNull();
    expect(consentInFragment('#access_token=abc')).toBeNull();
  });

  it('signs with a key, so a state cannot be made without it', async () => {
    const a = await hmac('server-key', `${ME}.123`);
    expect(a).toBe(await hmac('server-key', `${ME}.123`));
    expect(a).not.toBe(await hmac('server-key', `${SOMEONE_ELSE}.123`));
    expect(a).not.toBe(await hmac('other-key', `${ME}.123`));
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});
