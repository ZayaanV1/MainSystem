import type { LlmFailure, LlmProvider, LlmRequest, LlmResult } from './types.ts';

/**
 * A provider that falls back to a second one.
 *
 * The chatbot runs on Groq when a key exists and on Gemini otherwise — and
 * until now a Groq failure was the end of the question, even with a working
 * Gemini key sitting right beside it. When Groq's catalogue moved and the
 * model the app asked for was withdrawn, every question failed, although the
 * app could have answered all of them.
 *
 * Only failures of the PROVIDER fall through. A refusal is an answer about
 * the question and asking elsewhere would be shopping for a different one;
 * running out of quota is governed by the budget the caller already applied,
 * and quietly spending a shared pool because a private one ran dry would
 * defeat it.
 */
const FALL_THROUGH: LlmFailure[] = ['retired', 'unavailable', 'malformed', 'unconfigured'];

export function withFallback(primary: LlmProvider, secondary: LlmProvider): LlmProvider {
  return {
    name: `${primary.name}+${secondary.name}`,
    configured: primary.configured || secondary.configured,

    async complete<T>(request: LlmRequest): Promise<LlmResult<T>> {
      const first = await primary.complete<T>(request);
      // A per-minute throttle is not a spent quota: it clears in seconds, and
      // answering from the second provider meanwhile beats "try later". A
      // daily limit still stops here, as the budget intends.
      const burst = first.ok === false && first.failure === 'quota' && /per minute|\(TPM\)|\(RPM\)|tokens per minute|requests per minute/i.test(first.message);
      if (first.ok || (!FALL_THROUGH.includes(first.failure) && !burst) || !secondary.configured) return first;

      const second = await secondary.complete<T>(request);
      if (second.ok) return { ...second, provider: `${second.provider} (after ${primary.name}: ${first.failure})` };

      // Both failed. Report the first — it is the one that was meant to answer
      // — with the second's reason attached, so neither is hidden.
      return { ...first, message: `${first.message} Then ${second.provider}: ${second.message}`.slice(0, 400) };
    },
  };
}

/**
 * A provider that answers only once `allow` says the call may be paid for.
 *
 * For the shared key standing behind an account's own one. An account with
 * its own Groq key skips the daily budget, which is right while Groq answers.
 * But a Groq key that does not work (any text pasted in the field, Groq
 * answering 401) fell through to Gemini on the SHARED key, with no budget
 * taken: unlimited chat on the shared pool for anyone who typed junk into the
 * Groq field (Dec 2026 review). Wrapped in this, the fallback takes a slot
 * from the daily budget first, and stands down as a spent quota when there is
 * none.
 */
export function gated(inner: LlmProvider, allow: () => Promise<boolean>): LlmProvider {
  return {
    name: inner.name,
    configured: inner.configured,
    async complete<T>(request: LlmRequest): Promise<LlmResult<T>> {
      if (!(await allow())) {
        return {
          ok: false,
          failure: 'quota',
          message: 'Your own Groq key did not answer, and the shared allowance is used up for today.',
          provider: inner.name,
        };
      }
      return inner.complete<T>(request);
    },
  };
}
