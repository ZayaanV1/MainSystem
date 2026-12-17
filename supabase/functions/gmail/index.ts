/**
 * gmail — connecting an account's Gmail, read-only, so Abood can search it.
 *
 *   POST with the user's JWT: { action: 'status' | 'start' | 'finish' | 'disconnect' }.
 *     start returns Google's consent address; the app sends the browser there.
 *     finish { code, state } trades the code for a refresh token and stores it
 *     in gmail_links, only if the signed-in caller is the user the state names.
 *   GET from Google (?code&state): the consent came back. Nothing is linked
 *     here: the browser is sent to the app's Gmail page with the code and state
 *     in the fragment, and the app finishes with its own session.
 *
 * Google's redirect carries no login, so `state` names the user: their id and
 * an expiry, signed with HMAC so it cannot be forged or replayed late. The
 * signing key is the service-role key, which never leaves the server. Why the
 * redirect alone no longer finishes the link is in _shared/gmailLink.ts.
 */

import { corsFor } from '../_shared/cors.ts';
import { readBody } from '../_shared/body.ts';
import { sameSecret } from '../_shared/secret.ts';
import { GMAIL_SCOPE } from '../_shared/gmail.ts';
import { appReturn, finishRefusal, hmac, STATE_MS } from '../_shared/gmailLink.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string): string => Deno.env.get(k) ?? '';
const SUPABASE_URL = env('SUPABASE_URL');
const SERVICE_ROLE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const APP_URL = env('APP_URL');
const CLIENT_ID = env('GOOGLE_CLIENT_ID');
const CLIENT_SECRET = env('GOOGLE_CLIENT_SECRET');
const REDIRECT = `${SUPABASE_URL}/functions/v1/gmail`;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const sign = (text: string) => hmac(SERVICE_ROLE_KEY, text);

/** The user a returning consent belongs to, or null if the state is forged or stale. */
async function userOfState(state: string): Promise<string | null> {
  const [userId, expires, mac] = state.split('.');
  if (!userId || !expires || !mac || Number(expires) < Date.now()) return null;
  return sameSecret(mac, await sign(`${userId}.${expires}`)) ? userId : null;
}

/** A redirect that keeps the code out of caches and out of any Referer. */
const goTo = (location: string) =>
  new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

/** Google's redirect. Checks the state is ours and fresh, then hands the code to the app to finish. */
async function callback(url: URL): Promise<Response> {
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code');
  if (!(await userOfState(state))) return goTo(appReturn(APP_URL, { result: 'expired' }));
  if (!code) return goTo(appReturn(APP_URL, { result: 'declined' }));
  return goTo(appReturn(APP_URL, { code, state }));
}

/** The code traded and stored for `userId`, who has already been matched to the state. */
async function link(userId: string, code: string): Promise<string | null> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT, grant_type: 'authorization_code' }),
  });
  const token = await res.json().catch(() => ({}));
  if (!res.ok || !token.refresh_token) {
    console.error('gmail token exchange failed', res.status, token.error);
    return 'Google did not finish connecting. Try again.';
  }
  if (!String(token.scope ?? '').includes(GMAIL_SCOPE)) return 'Gmail was not connected: Google did not grant read access.';

  const profile = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${token.access_token}` },
  }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

  const { error } = await admin
    .from('gmail_links')
    .upsert({ user_id: userId, email: profile.emailAddress ?? null, refresh_token: token.refresh_token, created_at: new Date().toISOString() });
  if (error) {
    console.error('gmail link not saved', error.message);
    return 'Google did not finish connecting. Try again.';
  }
  return null;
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
  const userId = user.user.id;

  const read = await readBody(
    req,
    { action: { type: 'string', max: 20 }, code: { type: 'string', max: 2048 }, state: { type: 'string', max: 512 } },
    8 * 1024,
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
    const code = read.body.code ?? '';
    if (!code) return json({ ok: false, reason: 'Gmail was not connected: Google did not grant read access.' });
    // Only the account the consent was started from may finish it.
    const refusal = finishRefusal(await userOfState(read.body.state ?? ''), userId);
    if (refusal) return json({ ok: false, reason: refusal });
    const problem = await link(userId, code);
    return problem ? json({ ok: false, reason: problem }) : json({ ok: true });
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
