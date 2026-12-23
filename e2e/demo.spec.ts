import { test, expect } from './fixtures';

// The demo on the welcome page: it loads, plays, and can be stepped and paused.
test('the demo plays, and its steps can be chosen', async ({ page }) => {
  await page.goto('/?signedout');
  const steps = page.getByRole('group', { name: 'Demo steps' });
  await steps.scrollIntoViewIfNeeded();
  const screen = page.frameLocator('iframe[title="Knott demo"]');
  await expect(screen.getByRole('heading', { name: 'Courses', includeHidden: true })).toBeAttached();
  await page.locator('.kd-view').scrollIntoViewIfNeeded();
  // It moves on by itself.
  await expect(steps.getByRole('button', { name: 'Check the dates' })).toHaveAttribute('aria-current', 'step', { timeout: 15_000 });

  await steps.getByRole('button', { name: 'Pause' }).click();
  await steps.getByRole('button', { name: 'See your week' }).click();
  await expect(steps.getByRole('button', { name: 'See your week' })).toHaveAttribute('aria-current', 'step');
  await expect(steps.getByRole('button', { name: 'Play' })).toBeVisible();
});

test('with motion reduced it holds still on finished frames', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?signedout');
  const steps = page.getByRole('group', { name: 'Demo steps' });
  await steps.scrollIntoViewIfNeeded();
  await expect(steps.getByRole('button', { name: 'Pause' })).toHaveCount(0);
  await steps.getByRole('button', { name: 'Check the dates' }).click();
  const screen = page.frameLocator('iframe[title="Knott demo"]');
  await expect(screen.getByText('Check what the syllabus says')).toBeAttached();
});
