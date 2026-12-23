import { describe, expect, it } from 'vitest';
import { readAuthLink } from './authLink';

describe('readAuthLink', () => {
  it('reads a recovery link', () => {
    const link = readAuthLink('#access_token=aaa&expires_in=3600&refresh_token=bbb&token_type=bearer&type=recovery');
    expect(link).toEqual({ tokens: { access_token: 'aaa', refresh_token: 'bbb' }, type: 'recovery', error: null });
  });

  it('reads a confirmation link as a sign-in, not a recovery', () => {
    expect(readAuthLink('#access_token=a&refresh_token=b&type=signup')?.type).toBe('signup');
  });

  it('reports an expired link in words', () => {
    const link = readAuthLink('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    expect(link?.tokens).toBeNull();
    expect(link?.error).toBe('Email link is invalid or has expired');
  });

  it('ignores fragments that are not auth links', () => {
    expect(readAuthLink('')).toBeNull();
    expect(readAuthLink('#')).toBeNull();
    expect(readAuthLink('#section-2')).toBeNull();
  });

  it('does not sign in from half a token pair', () => {
    expect(readAuthLink('#access_token=a&type=recovery')?.tokens).toBeNull();
  });
});

import { beforeEach } from 'vitest';
import { expectAuthReturn, linkIdentity, linkWasExpected, returnKindOf, takeExpectedReturn } from './authLink';

function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256' })}.${b64(claims)}.sig`;
}

describe('which links sign in without asking', () => {
  const t0 = 1_800_000_000_000;

  it('takes a Google return that this device started', () => {
    expect(linkWasExpected(null, { kind: 'oauth', at: t0 }, t0 + 60_000)).toBe(true);
  });

  it('asks about a link nobody here started', () => {
    expect(linkWasExpected(null, null, t0)).toBe(false);
    expect(linkWasExpected('recovery', null, t0)).toBe(false);
  });

  it('asks when the link is a different kind from the one started', () => {
    expect(linkWasExpected('recovery', { kind: 'oauth', at: t0 }, t0 + 1_000)).toBe(false);
    expect(linkWasExpected(null, { kind: 'signup', at: t0 }, t0 + 1_000)).toBe(false);
  });

  it('asks once the window has passed', () => {
    expect(linkWasExpected(null, { kind: 'oauth', at: t0 }, t0 + 31 * 60_000)).toBe(false);
    expect(linkWasExpected('signup', { kind: 'signup', at: t0 }, t0 + 23 * 60 * 60_000)).toBe(true);
    expect(linkWasExpected('signup', { kind: 'signup', at: t0 }, t0 + 25 * 60 * 60_000)).toBe(false);
  });

  it('maps link types to the sign-in they answer', () => {
    expect(returnKindOf(null)).toBe('oauth');
    expect(returnKindOf('recovery')).toBe('recovery');
    expect(returnKindOf('signup')).toBe('signup');
    expect(returnKindOf('something-else')).toBeNull();
  });
});

describe('the noted sign-in', () => {
  beforeEach(() => localStorage.clear());

  it('answers one link and is then forgotten', () => {
    expectAuthReturn('recovery', 5);
    expect(takeExpectedReturn()).toEqual({ kind: 'recovery', at: 5 });
    expect(takeExpectedReturn()).toBeNull();
  });

  it('ignores a stored value it did not write', () => {
    localStorage.setItem('knott.auth.expect', '{"kind":"admin","at":1}');
    expect(takeExpectedReturn()).toBeNull();
  });
});

describe('linkIdentity', () => {
  it('names the account a link signs in to', () => {
    expect(linkIdentity(token({ sub: 'u1', email: 'a@example.com' }))).toEqual({ id: 'u1', email: 'a@example.com' });
  });

  it('copes with a token it cannot read', () => {
    expect(linkIdentity('not-a-token')).toEqual({ id: null, email: null });
    expect(linkIdentity('a.!!!.c')).toEqual({ id: null, email: null });
  });
});
