/**
 * gmail — connecting an account's Gmail, read-only, so Abood can search it.
 *
 *   POST with the user's JWT: { action: 'status' | 'start' | 'disconnect' }.
 *     start returns Google's consent address; the app sends the browser there.
 *   GET from Google (?code&state): the consent came back. Nothing is stored
 *     here: the browser is sent on to Settings with the code and state in the
 *     address's fragment.
 *   POST { action: 'finish', code, state } with the user's JWT: Settings hands
 *     the code back from a signed-in session. The code is traded for a refresh
 *     token and stored in gmail_links only if the state was signed for THAT
 *     session's account.
 *
 * `state` carries the user: their id and an expiry, signed with HMAC so it
 * cannot be forged or replayed late. The signing key is the service-role key,
 * which never leaves the server.
 *
 * Why the code goes through the app (Dec 2026 audit). The signed state proved
 * which account STARTED the consent, not who finished it. Someone could press
 * Connect Gmail in their own account, copy Google's consent address and get
 * another person to open it; that person consented with their own Google
 * account, and their inbox was linked to the first person's Abood. Finishing
 * from the signed-in app ties the consent to the browser that lands: a state
 * made for another account is refused.
 */

import { corsFor } from '../_shared/cors.ts';
import { readBody } from '../_shared/body.ts';
import { sameSecret } from '../_shared/secret.ts';
import { GMAIL_SCOPE } from '../_shared/gmail.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { isConnectedAppToken } from '../_shared/apptoken.ts';

const env = (k: string): string => Deno.env.get(k) ?? '';
const SUPABASE_URL = env('SUPABASE_URL');
const SERVICE_ROLE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const APP_URL = env('APP_URL');
const CLIENT_ID = env('GOOGLE_CLIENT_ID');
const CLIENT_SECRET = env('GOOGLE_CLIENT_SECRET');
const REDIRECT = `${SUPABASE_URL}/functions/v1/gmail`;
const STATE_MS = 10 * 60_000;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function sign(text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SERVICE_ROLE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The user a returning consent belongs to, or null if the state is forged or stale. */
async function userOfState(state: string): Promise<string | null> {
  const [userId, expires, mac] = state.split('.');
  if (!userId || !expires || !mac || Number(expires) < Date.now()) return null;
  return sameSecret(mac, await sign(`${userId}.${expires}`)) ? userId : null;
}

// Settings' Gmail page, where the result is read and announced.
const PAGE = `${APP_URL}/settings/gmail`;
const back = (result: string) => Response.redirect(`${PAGE}?gmail=${result}`, 302);

/** Google came back. Pass the code to the signed-in app; store nothing here. */
async function callback(url: URL): Promise<Response> {
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code');
  if (!(await userOfState(state))) return back('expired');
  if (!code) return back('declined');
  // The fragment never reaches a server, so the code is not written to any
  // access log on the way to the app.
  const hash = new URLSearchParams({ gmail_code: code, gmail_state: state }).toString();
  return Response.redirect(`${PAGE}#${hash}`, 302);
}

type Finish = { ok: true } | { ok: false; reason: string };

const FINISH_FAILED = 'Google did not finish connecting. Try again.';

/** The signed-in app handed the code back: trade it, if the state is this account's. */
async function finish(sessionUser: string, code: string, state: string): Promise<Finish> {
  const userId = await userOfState(state);
  if (!userId) return { ok: false, reason: 'That took too long. Connect again.' };
  // The consent was started by another account. Never link it to either.
  if (userId !== sessionUser) return { ok: false, reason: 'That Gmail link was started from another account, so it was not connected.' };

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT, grant_type: 'authorization_code' }),
  });
  const token = await res.json().catch(() => ({}));
  if (!res.ok || !token.refresh_token) {
    console.error('gmail token exchange failed', res.status, token.error);
    return { ok: false, reason: FINISH_FAILED };
  }
  if (!String(token.scope ?? '').includes(GMAIL_SCOPE)) return { ok: false, reason: 'Gmail was not connected: Google did not grant read access.' };

  const profile = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${token.access_token}` },
  }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})) as { emailAddress?: string };

  const { error } = await admin
    .from('gmail_links')
    .upsert({ user_id: userId, email: profile.emailAddress ?? null, refresh_token: token.refresh_token, created_at: new Date().toISOString() });
  if (error) {
    console.error('gmail link not saved', error.message);
    return { ok: false, reason: FINISH_FAILED };
  }
  return { ok: true };
}

Deno.serve(async (req) => {
  const cors = corsFor(req, APP_URL);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method === 'GET') return callback(new URL(req.url));
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'not authorised' }, 401);
  const { data: user, error: userError } = await admin.auth.getUser(auth.slice(7));
  if (userError || !user?.user) return json({ error: 'not authorised' }, 401);
  // Linking or unlinking an inbox is the app's, never a connected app's.
  if (isConnectedAppToken(auth.slice(7))) return json({ error: 'not authorised' }, 403);
  const userId = user.user.id;

  const read = await readBody(
    req,
    { action: { type: 'string', max: 20 }, code: { type: 'string', max: 2048 }, state: { type: 'string', max: 512 } },
    4096,
  );
  if (!read.ok) return json({ ok: false, reason: read.error }, read.status);
  const action = read.body.action;

  if (action === 'status') {
    const { data } = await admin.from('gmail_links').select('email').eq('user_id', userId).maybeSingle();
    return json({ ok: true, configured: Boolean(CLIENT_ID && CLIENT_SECRET), connected: Boolean(data), email: data?.email ?? null });
  }

  if (action === 'start') {
    if (!CLIENT_ID || !CLIENT_SECRET) return json({ ok: false, reason: 'Gmail is not set up on the server yet.' });
    const expires = String(Date.now() + STATE_MS);
    const state = `${userId}.${expires}.${await sign(`${userId}.${expires}`)}`;
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: GMAIL_SCOPE,
      access_type: 'offline',
      // Always ask, so Google always hands back a refresh token.
      prompt: 'consent',
      include_granted_scopes: 'false',
      state,
    }).toString();
    return json({ ok: true, url: url.toString() });
  }

  if (action === 'finish') {
    if (!CLIENT_ID || !CLIENT_SECRET) return json({ ok: false, reason: 'Gmail is not set up on the server yet.' });
    const { code, state } = read.body;
    if (!code || !state) return json({ ok: false, reason: FINISH_FAILED }, 400);
    return json(await finish(userId, code, state));
  }

  if (action === 'disconnect') {
    const { data } = await admin.from('gmail_links').select('refresh_token').eq('user_id', userId).maybeSingle();
    // Revoke at Google first, so the token stops working even if it was copied; the row goes either way.
    if (data?.refresh_token) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(data.refresh_token)}`, { method: 'POST' }).catch(() => null);
    }
    const { error } = await admin.from('gmail_links').delete().eq('user_id', userId);
    return error ? json({ ok: false, reason: 'That did not go through. Try again.' }) : json({ ok: true });
  }

  return json({ ok: false, reason: 'Unknown action.' }, 400);
});
