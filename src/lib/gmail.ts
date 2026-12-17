import { supabase } from './supabase';

/** Read-only Gmail for Abood (functions/gmail). The app learns whether it is linked, never the token. */
export type GmailStatus = { configured: boolean; connected: boolean; email: string | null };

async function call(action: string, extra: Record<string, string> = {}): Promise<Record<string, unknown>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, reason: 'You are signed out. Sign in and try again.' };
  try {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gmail`, {
      method: 'POST',
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...extra }),
    });
    return (await res.json().catch(() => ({ ok: false, reason: `Gmail setup answered with an error (${res.status}).` }))) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: 'You look to be offline. Try again when you’re connected.' };
  }
}

const reasonOf = (b: Record<string, unknown>) => (typeof b.reason === 'string' ? b.reason : 'That didn’t work. Try again.');

export async function gmailStatus(): Promise<GmailStatus | string> {
  const b = await call('status');
  return b.ok ? { configured: Boolean(b.configured), connected: Boolean(b.connected), email: (b.email as string) ?? null } : reasonOf(b);
}

/** Sends the browser to Google's consent screen; returns a reason only if it could not. */
export async function connectGmail(): Promise<string | null> {
  const b = await call('start');
  if (!b.ok || typeof b.url !== 'string') return reasonOf(b);
  window.location.href = b.url;
  return null;
}

/**
 * What Google's consent left in the address on the way back: a code and the
 * state it was asked with, in the fragment. Read once, then removed.
 */
export function readGmailReturn(hash: string): { code: string; state: string } | null {
  if (!hash || hash.length < 2) return null;
  const p = new URLSearchParams(hash.slice(1));
  const code = p.get('gmail_code');
  const state = p.get('gmail_state');
  return code && state ? { code, state } : null;
}

/**
 * Finishes connecting from this signed-in session. The server links the inbox
 * only if the consent was started by this same account, so a consent address
 * someone else made cannot attach an inbox to their account.
 */
export async function finishGmail(code: string, state: string): Promise<string | null> {
  const b = await call('finish', { code, state });
  return b.ok ? null : reasonOf(b);
}

export async function disconnectGmail(): Promise<string | null> {
  const b = await call('disconnect');
  return b.ok ? null : reasonOf(b);
}
