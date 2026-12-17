import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

/**
 * Every function is deployed with verify_jwt = false (supabase/config.toml), so
 * the platform checks nothing and each one must check for itself. That is easy
 * to get wrong silently: a new function copied without its gate is open to the
 * internet and nothing fails. This reads the source and requires each function
 * to name the way it authenticates callers.
 */
describe('every edge function authenticates its own callers', () => {
  const GATES: Record<string, RegExp> = {
    // A connected app's token (it carries client_id) passes getUser too, so
    // each function that takes the app's session refuses one after it.
    assist: /auth\.getUser\([\s\S]*isConnectedAppToken\(/,
    dispatch: /sameSecret\(presented, CRON_SECRET\)[\s\S]*auth\.getUser\([\s\S]*isConnectedAppToken\(/,
    feeds: /sameSecret\(presented, CRON_SECRET\)[\s\S]*auth\.getUser\([\s\S]*isConnectedAppToken\(/,
    checkin: /sameSecret\([^)]*x-cron-secret/,
    telegram: /sameSecret\([^)]*x-telegram-bot-api-secret-token/,
    imessage: /bridgeOwner\(/,
    // Public by design: a calendar app cannot present a login. The token is
    // the credential, and a miss is a bare 404.
    calendar: /ics_token/,
    // AI apps: the account's own OAuth token, verified, and only one issued to
    // a connected app (it must carry client_id).
    mcp: /auth\.getUser\(token\)[\s\S]*client_id/,
    // The app's calls carry a JWT; Google's consent redirect carries none and
    // stores nothing: the code is finished from the signed-in app, and only
    // when the signed state names that same account.
    gmail: /sameSecret\(mac, await sign\([\s\S]*userId !== sessionUser[\s\S]*auth\.getUser\([\s\S]*isConnectedAppToken\(/,
    // A Shortcut has no login: the account's share key, compared by its
    // SHA-256 against the stored hash, before anything is written.
    share: /share_token_hash[\s\S]*if \(!owner\) return denied\(\)[\s\S]*from\('inbox_items'\)/,
  };

  const functions = readdirSync('supabase/functions', { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== '_shared')
    .map((d) => d.name)
    .sort();

  it('knows every function there is', () => {
    expect(functions).toEqual(Object.keys(GATES).sort());
  });

  for (const name of Object.keys(GATES)) {
    it(`${name} checks before it reads or writes`, () => {
      const source = readFileSync(`supabase/functions/${name}/index.ts`, 'utf8');
      expect(source).toMatch(GATES[name]);
      // No private comparison of its own: the shared one refuses empty secrets.
      expect(source).not.toMatch(/function (sameSecret|timingSafeEqual)\(/);
      // Nor its own copy of the CORS rule, which had already drifted once.
      expect(source).not.toMatch(/function corsFor\(/);
    });
  }
});
