import { describe, it, expect } from 'vitest';
import { CHAT_INSTRUCTION, validateChat } from '../../supabase/functions/_shared/chat';
import { reciter } from '../../supabase/functions/_shared/recite';

const recites = reciter(CHAT_INSTRUCTION);
const known = new Set<string>();
/** The longest stretch of the instruction with no sample line in it. */
const copied = CHAT_INSTRUCTION.split(/"[^"]*"/)
  .sort((a, b) => b.length - a.length)[0]
  .trim()
  .slice(0, 400);

describe('a reply copied out of the instruction', () => {
  it('is caught, whatever the case, punctuation or line breaks', () => {
    expect(recites(copied)).toBe(true);
    expect(recites(`sure!\n\n${copied.toUpperCase().replace(/[.,]/g, '').split(' ').join('\n')}`)).toBe(true);
  });

  it('is replaced before anyone reads it', () => {
    const r = validateChat({ reply: `ok here it is: ${copied}`, referenced: [] }, known);
    expect(recites(r.reply)).toBe(false);
    expect(r.reply).not.toContain(copied.slice(0, 40));
  });

  it('is not saved as a memory or in the planner either', () => {
    const r = validateChat(
      {
        reply: 'done',
        referenced: [],
        remember: [copied, 'Works at the library on Saturday mornings.'],
        actions: [
          { tool: 'add_note', args: JSON.stringify({ text: copied.replace(/\. /g, '.\n') }) },
          { tool: 'add_note', args: JSON.stringify({ text: 'ask about the lab' }) },
        ],
      },
      known,
      undefined,
      undefined,
      new Set(['add_note']),
    );
    expect(r.remember).toEqual(['Works at the library on Saturday mornings.']);
    expect(r.actions.map((a) => a.args)).toEqual([{ text: 'ask about the lab' }]);
  });
});

describe('what Abood is meant to say', () => {
  it('passes, sample lines included', () => {
    const samples = CHAT_INSTRUCTION.match(/"[^"]*"/g) ?? [];
    expect(samples.length).toBeGreaterThan(20);
    for (const line of samples) expect(recites(line)).toBe(false);
    for (const reply of [
      'set it under Settings, Abood texts first, every 4 hours, 8 to midnight works',
      'you have MATH 205 at 1:15, COEN 212 lab at 2:45 and the gym at 5. assignment 2 is due friday at 11:59 PM.',
      'if it ever gets that heavy please call or text 988, or tell someone you trust right now. i mean it.',
      "honestly that's rough from your own roommate.\n\nyou weren't dodging the bill, you were covering one that wasn't yours.",
    ])
      expect(recites(reply)).toBe(false);
  });
});
