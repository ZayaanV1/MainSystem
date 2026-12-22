import { test, expect, openToday, row } from './fixtures';

// Desktop only: the keyboard and the mouse.

test('the command palette opens with a shortcut and goes where it is told', async ({ page }) => {
  await openToday(page);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  const palette = page.getByRole('dialog');
  await expect(palette).toBeVisible();
  await page.keyboard.type('schedule');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Schedule', level: 1 })).toBeVisible();
});

test('dragging work to another day moves it, and it can be undone', async ({ page }) => {
  await page.goto('/week');
  await expect(page.getByRole('heading', { name: 'Schedule', level: 1 })).toBeVisible();
  const card = row(page, 'Read chapter 6 and annotate');
  await card.scrollIntoViewIfNeeded();
  // The day's own drop area in the list, not the strip of days above it.
  const target = page.locator('[data-day="2026-10-17"]').last();
  const from = await card.boundingBox();
  if (!from) throw new Error('row not on screen');
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + from.height / 2 + 10, { steps: 4 });
  // Held near the bottom edge, the page scrolls until the day comes into view.
  await page.mouse.move(from.x + 40, page.viewportSize()!.height - 10, { steps: 12 });
  await expect(target).toBeInViewport({ ratio: 0.3 });
  await page.mouse.move(from.x + 40, page.viewportSize()!.height / 2);
  const to = (await target.boundingBox())!;
  await page.mouse.move(to.x + 40, to.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(card).toContainText('3 days');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card).toContainText('tomorrow');
});
