import { describe, expect, it } from 'vitest';
import { bodyText } from '../../supabase/functions/_shared/gmail';
import { outsideTextInFront, TOOL_NAMES } from '../../supabase/functions/_shared/aboodtools';
import { ALL_TOOLS } from '../../supabase/functions/_shared/tools';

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

describe('finishing a Gmail link (Dec 2026 audit)', () => {
  it('reads the code and state from the fragment, and nothing else', async () => {
    const { readGmailReturn } = await import('./gmail');
    expect(readGmailReturn('#gmail_code=4%2F0abc&gmail_state=u.1.mac')).toEqual({ code: '4/0abc', state: 'u.1.mac' });
    expect(readGmailReturn('#gmail_code=abc')).toBeNull();
    expect(readGmailReturn('#access_token=x&refresh_token=y')).toBeNull();
    expect(readGmailReturn('')).toBeNull();
  });
});

describe('a connected app\'s token', () => {
  const jwt = (claims: object) => `h.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.s`;

  it('is told from the app\'s own session by client_id alone', async () => {
    const { isConnectedAppToken } = await import('../../supabase/functions/_shared/apptoken');
    expect(isConnectedAppToken(jwt({ sub: 'u', client_id: 'claude' }))).toBe(true);
    expect(isConnectedAppToken(jwt({ sub: 'u', role: 'authenticated' }))).toBe(false);
    expect(isConnectedAppToken(jwt({ sub: 'u', client_id: '' }))).toBe(false);
    expect(isConnectedAppToken('not a token')).toBe(false);
  });
});
