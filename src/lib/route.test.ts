import { describe, it, expect } from 'vitest';
import { formatRoute, parseRoute, type Route } from './route';

const id = '3f2a9c1e-7b44-4d2e-9a10-5c6d7e8f9a0b';

describe('routes', () => {
  it('reads every screen, and anything unknown as Today', () => {
    expect(parseRoute('/', '').screen).toBe('today');
    expect(parseRoute('/week', '').screen).toBe('week');
    expect(parseRoute('/ask/', '').screen).toBe('ask');
    expect(parseRoute('/nonsense', '').screen).toBe('today');
  });

  it('reads Month’s day, a Settings page and an open item', () => {
    expect(parseRoute('/month', '?day=2026-10-07')).toEqual({ screen: 'month', day: '2026-10-07' });
    expect(parseRoute('/settings/abood', '')).toEqual({ screen: 'settings', page: 'abood' });
    expect(parseRoute(`/plan/${id}`, '')).toEqual({ screen: 'plan', course: id });
    expect(parseRoute(`/work/${id}`, '')).toEqual({ screen: 'work', item: id });
    expect(parseRoute('/week', `?work=${id}`)).toEqual({ screen: 'week', open: { kind: 'work', id } });
    expect(parseRoute('/', `?inbox=${id}`)).toEqual({ screen: 'today', open: { kind: 'inbox', id } });
  });

  it('ignores malformed values rather than passing them on', () => {
    expect(parseRoute('/month', '?day=tomorrow')).toEqual({ screen: 'month' });
    expect(parseRoute('/', '?work=<script>')).toEqual({ screen: 'today' });
    expect(parseRoute('/settings/../../etc', '')).toEqual({ screen: 'settings' });
    expect(parseRoute('/plan/not-a-course!', '')).toEqual({ screen: 'plan' });
    expect(parseRoute('/work', '')).toEqual({ screen: 'today' });
    expect(parseRoute('/work/nope!', '')).toEqual({ screen: 'today' });
  });

  it('writes back what it reads', () => {
    const routes: Route[] = [
      { screen: 'today' },
      { screen: 'month', day: '2026-10-07' },
      { screen: 'settings', page: 'notifications' },
      { screen: 'plan', course: id },
      { screen: 'work', item: id },
      { screen: 'plan', course: id, open: { kind: 'work', id } },
      { screen: 'search', open: { kind: 'work', id } },
      { screen: 'today', open: { kind: 'inbox', id } },
    ];
    for (const r of routes) {
      const url = new URL(formatRoute(r), 'https://example.test');
      expect(parseRoute(url.pathname, url.search)).toEqual(r);
    }
    expect(formatRoute({ screen: 'today' })).toBe('/');
  });
});

// Vercel answers 404 for any address vercel.json does not list, and the dev server never shows it.
it('every page the app draws is served by the host', async () => {
  const { rewrites } = (await import('../../vercel.json')).default;
  const served = (path: string) =>
    rewrites.some((r) => new RegExp(`^${r.source.replace(/:\w+(\([^)]+\))?/g, (_, list) => list ?? '[^/]+')}$`).test(path));
  const pages = ['/week', '/month', '/search', '/ask', '/plan', '/settings', '/plan/abc', '/settings/help', '/work/abc', '/oauth/consent', '/notch'];
  expect(pages.filter((p) => !served(p))).toEqual([]);
  expect(served('/nonsense')).toBe(false);
});
