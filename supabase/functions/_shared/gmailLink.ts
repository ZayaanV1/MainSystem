/**
 * Linking Gmail: whose consent came back (functions/gmail).
 *
 * From the 13 Dec audit, fix 2. `state` used to carry only a user id and an
 * expiry, signed by the server, and the Google redirect alone finished the
 * link. A signature proves the server made the state; it does not prove the
 * browser coming back belongs to that user. So anyone could press Connect
 * Gmail in their own account, copy Google's consent address, and send it to
 * someone else: if that person approved, THEIR Gmail was stored on the
 * SENDER's account, and the sender's Abood could search it.
 *
 * Now the redirect finishes nothing. It hands the one-time code and the state
 * back to the app, in the address's fragment (never sent to a server or in a
 * Referer), and the app finishes with its own signed-in session. The server
 * links the Gmail only when that session's user is the user the state was
 * signed for, so a consent started by someone else is refused in the browser
 * of the person who approved it, and the code never reaches the sender.
 *
 * Checking the app session, not a cookie on the functions host, is the point:
 * that host is a third party to the app, Safari drops cookies set there, and a
 * cookie would only prove the same browser, not the same account.
 *
 * Plain Web APIs only, so the same code runs in Deno and under vitest.
 */

export const STATE_MS = 10 * 60_000;

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function hmac(key: string, text: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text))));
}

/** Where the app takes a finished or failed consent back: the Gmail page itself. */
export function appReturn(appUrl: string, outcome: { result: string } | { code: string; state: string }): string {
  const base = `${appUrl.replace(/\/+$/, '')}/settings/gmail`;
  if ('result' in outcome) return `${base}?gmail=${encodeURIComponent(outcome.result)}`;
  const fragment = new URLSearchParams({ gmail_code: outcome.code, gmail_state: outcome.state }).toString();
  return `${base}#${fragment}`;
}

/**
 * Whether the signed-in caller may finish this consent: only the account the
 * state was signed for. `owner` is the state's user, already verified (or null
 * when forged or stale).
 */
export function finishRefusal(owner: string | null, caller: string): string | null {
  if (!owner) return 'That took too long. Connect again.';
  if (owner !== caller) return 'This Gmail consent was started from a different account, so it was not connected. Connect again from here.';
  return null;
}
