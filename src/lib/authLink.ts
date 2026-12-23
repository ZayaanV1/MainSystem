/**
 * What an email link carried, read from the address once and then removed
 * from it.
 *
 * The client does not read the address itself (detectSessionInUrl is off),
 * so a token in it can never be picked up by accident on some later load;
 * this reads it exactly once, at start, on purpose. Supabase puts a link's
 * session in the fragment (#access_token=…&type=recovery), or an error
 * (#error_description=…) when the link has expired or been used.
 */
export function readAuthLink(hash: string): {
  tokens: { access_token: string; refresh_token: string } | null;
  type: string | null;
  error: string | null;
} | null {
  if (!hash || hash.length < 2) return null;
  const p = new URLSearchParams(hash.slice(1));
  const access = p.get('access_token');
  const refresh = p.get('refresh_token');
  const error = p.get('error_description') ?? p.get('error');
  if (!access && !error) return null;
  return {
    tokens: access && refresh ? { access_token: access, refresh_token: refresh } : null,
    type: p.get('type'),
    error,
  };
}

/*
 * Whether a link's session may be taken without asking.
 *
 * Supabase returns a session in the fragment (implicit flow), and anyone can
 * write such a fragment: sign in to your own account, copy your tokens into
 * https://www.getknott.dev/#access_token=…, send the link. Taken blindly, it
 * would quietly switch the person who opens it into the sender's account, and
 * everything they captured afterwards would be the sender's to read (Dec 2026
 * review). The desktop shell's knot://auth link carries the same fragment and
 * any website can open it.
 *
 * So the app notes, on this device, each sign-in it starts that comes back
 * through the address: Google, a confirmation email, a reset email. A link
 * that answers one of those is taken as before. Any other link, or one that
 * would replace the account already signed in, is shown first with the
 * account it belongs to, and nothing changes until the person says so.
 * Cross-device email links still work: they ask once.
 */

const EXPECT_KEY = 'knott.auth.expect';

export type ReturnKind = 'oauth' | 'signup' | 'recovery';

/** How long a started sign-in waits for its return: Google is minutes, an email can sit for a day. */
const WINDOW_MS: Record<ReturnKind, number> = {
  oauth: 30 * 60_000,
  signup: 24 * 60 * 60_000,
  recovery: 24 * 60 * 60_000,
};

/** Notes that a sign-in of this kind was started here and will come back through the address. */
export function expectAuthReturn(kind: ReturnKind, now: number = Date.now()): void {
  try {
    localStorage.setItem(EXPECT_KEY, JSON.stringify({ kind, at: now }));
  } catch {
    // Not fatal: the link then asks before it signs in.
  }
}

/** Reads and forgets the noted sign-in, so one start answers one link. */
export function takeExpectedReturn(): { kind: ReturnKind; at: number } | null {
  try {
    const raw = localStorage.getItem(EXPECT_KEY);
    localStorage.removeItem(EXPECT_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { kind?: unknown; at?: unknown };
    if ((v.kind === 'oauth' || v.kind === 'signup' || v.kind === 'recovery') && typeof v.at === 'number') {
      return { kind: v.kind, at: v.at };
    }
    return null;
  } catch {
    return null;
  }
}

/** Which started sign-in a link's `type` answers. Google's return carries none. */
export function returnKindOf(type: string | null): ReturnKind | null {
  if (type == null) return 'oauth';
  if (type === 'recovery') return 'recovery';
  if (type === 'signup' || type === 'email' || type === 'invite' || type === 'magiclink' || type === 'email_change') return 'signup';
  return null;
}

/** True when a link answers a sign-in this device started, within its window. */
export function linkWasExpected(
  type: string | null,
  expected: { kind: ReturnKind; at: number } | null,
  now: number = Date.now(),
): boolean {
  if (!expected) return false;
  const kind = returnKindOf(type);
  if (!kind || kind !== expected.kind) return false;
  const age = now - expected.at;
  return age >= 0 && age <= WINDOW_MS[kind];
}

/**
 * Who a link's access token says it signs in, for the question shown before
 * taking it. Read without verifying: this only names the account, and
 * setSession checks the token with the server when it is taken.
 */
export function linkIdentity(accessToken: string): { id: string | null; email: string | null } {
  try {
    const part = accessToken.split('.')[1];
    if (!part) return { id: null, email: null };
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as { sub?: unknown; email?: unknown };
    return {
      id: typeof claims.sub === 'string' ? claims.sub : null,
      email: typeof claims.email === 'string' ? claims.email : null,
    };
  } catch {
    return { id: null, email: null };
  }
}
