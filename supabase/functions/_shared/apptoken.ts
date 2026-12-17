/**
 * Telling a connected app's token from the planner's own (Dec 2026 audit).
 *
 * A token that Supabase's OAuth server issues to a connected app (Claude, an
 * MCP client) is an ordinary access token for the account: getUser accepts it
 * everywhere the app's own session is accepted. The only difference is a
 * client_id claim. Without a check, a connected app could post to assist and
 * talk to Abood as the account (memory, conversation, Gmail), or change the
 * Gmail link and calendar feeds, none of which the consent page offers.
 *
 * Read only AFTER getUser has verified the token: this decodes, it does not
 * verify. functions/mcp is the one door that wants these tokens, and it
 * requires the claim instead of refusing it.
 */

export function tokenClaims(token: string): Record<string, unknown> {
  try {
    const part = token.split('.')[1] ?? '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const parsed = JSON.parse(atob(b64));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** True when the token was issued to a connected app rather than the planner itself. */
export function isConnectedAppToken(token: string): boolean {
  const id = tokenClaims(token).client_id;
  return typeof id === 'string' && id.length > 0;
}
