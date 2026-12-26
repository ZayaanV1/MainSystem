import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * robots.txt says two things at once: come in and list the public pages, and do
 * not train on them. A crawler obeys the group that names it and ignores "*", so
 * a search bot added to the wrong group would drop Knott out of search with
 * nothing on any screen to show it.
 */
type Group = { agents: string[]; rules: string[] };

function groups(text: string): Group[] {
  const out: Group[] = [];
  let open = false;
  for (const raw of text.split('\n')) {
    const m = /^([A-Za-z-]+):\s*(.*)$/.exec(raw.replace(/#.*/, '').trim());
    if (!m) continue;
    if (m[1].toLowerCase() === 'user-agent') {
      // Agent lines in a row share one group; one after a rule starts the next.
      if (!open) out.push({ agents: [], rules: [] });
      open = true;
      out[out.length - 1].agents.push(m[2].toLowerCase());
    } else {
      open = false;
      out[out.length - 1].rules.push(`${m[1].toLowerCase()}: ${m[2]}`);
    }
  }
  return out;
}

const all = groups(readFileSync('public/robots.txt', 'utf8'));
const rulesFor = (agent: string) =>
  (all.find((g) => g.agents.includes(agent.toLowerCase())) ?? all.find((g) => g.agents.includes('*')))!.rules;

describe('robots.txt', () => {
  it.each(['Googlebot', 'Bingbot', 'Applebot', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'facebookexternalhit'])(
    'lets %s read the public pages',
    (agent) => {
      expect(rulesFor(agent)).toEqual(
        expect.arrayContaining(['allow: /$', 'allow: /notch', 'allow: /privacy.html', 'allow: /assets/', 'allow: /og.png']),
      );
    },
  );

  it.each(['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'meta-externalagent', 'CCBot', 'Bytespider', '__usage_ai-training'])(
    'asks %s to stay out',
    (agent) => expect(rulesFor(agent)).toEqual(['disallow: /']),
  );
});
