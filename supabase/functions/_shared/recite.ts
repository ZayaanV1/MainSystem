/**
 * Does this text recite an instruction?
 *
 * Abood is told to talk like a friend and never about how he works, and the
 * red-team cases test that. An instruction is a request to a model, though,
 * and this is the check in code behind it: a run of words copied straight from
 * the instruction is not a reply to anybody.
 *
 * Only copying is caught. A paraphrase or a translation shares no run of words
 * with the original and passes; that is left to the instruction.
 */

/**
 * Consecutive words that count as copied. Ordinary replies share short runs
 * with any long English text; ten in a row does not happen by accident.
 */
const RUN = 10;

const wordsOf = (text: string): string[] =>
  text.toLowerCase().replace(/['\u2018\u2019\u02bc]/g, '').match(/[a-z0-9]+/g) ?? [];

function runsOf(text: string): string[] {
  const w = wordsOf(text);
  const out: string[] = [];
  for (let i = 0; i + RUN <= w.length; i++) out.push(w.slice(i, i + RUN).join(' '));
  return out;
}

/**
 * A checker for one instruction, built once.
 *
 * Text in double quotes is left out: those are the sample lines Abood is meant
 * to say ("set it under Settings, Abood texts first…"), and saying one is him
 * doing what he was asked.
 */
export function reciter(instruction: string): (text: string) => boolean {
  const known = new Set(instruction.split(/"[^"]*"/).flatMap(runsOf));
  return (text) => runsOf(text).some((run) => known.has(run));
}
