import type { Page } from '@playwright/test';
import { test, expect, row, toSchedule } from './fixtures';

const box = (page: Page) => page.getByRole('textbox', { name: 'Add deadlines or classes' });
const OUTLINE = 'Evaluation\nProblem set 1 (5%) due Oct 16\nLab 1 report 7.5%\nMidterm 25% Oct 30 6 p.m.\nTerm project 20%, date TBD';

async function readOutline(page: Page) {
  await page.goto('/plan');
  await box(page).fill(OUTLINE);
  await expect(page.getByText('This looks like a syllabus.')).toBeVisible();
  await page.getByRole('button', { name: 'Read it', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check what the syllabus says' })).toBeVisible();
}

// F05: a syllabus in, every deadline checked before anything is written (rule 6).
test.describe('Syllabus import', () => {
  test('nothing is added until it is confirmed, and undated work is kept', async ({ page }) => {
    await readOutline(page);
    await expect(page.getByText('Nothing is added yet.')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Add Problem set 1' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Add Midterm' })).toBeChecked();
    await expect(page.getByText('No date given')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Add Term project' })).toBeChecked();
    // Each item shows the line it came from, beside the table or under it.
    await expect(page.getByText('Term project 20%, date TBD').filter({ visible: true })).toBeVisible();

    // The browser's Back returns to Courses, with the paste still there.
    await page.goBack();
    await expect(box(page)).toHaveValue(OUTLINE);

    // Rule 6: still nothing on Schedule. Through the tab bar, not page.goto:
    // a reload would reset the in-memory sample and prove nothing.
    await toSchedule(page);
    await expect(row(page, 'Problem set 1')).toHaveCount(0);
  });

  test('confirming adds the work to Schedule', async ({ page }) => {
    await readOutline(page);
    await page.getByRole('checkbox', { name: 'Add Lab 1 report' }).uncheck();
    await page.getByRole('combobox', { name: 'Add to' }).selectOption({ label: 'PHYS 205' });
    await page.getByRole('button', { name: 'Add 3 to PHYS 205' }).click();
    await expect(page.getByText('3 items added to PHYS 205.')).toBeVisible();
    await expect(box(page)).toHaveValue('');
    await toSchedule(page);
    await expect(row(page, 'Problem set 1')).toBeVisible();
    await expect(row(page, 'Lab 1 report')).toHaveCount(0);
  });

  test('an exam takes its mark on its course page', async ({ page }) => {
    await readOutline(page);
    await page.getByRole('combobox', { name: 'Add to' }).selectOption({ label: 'PHYS 205' });
    await page.getByRole('button', { name: 'Add 4 to PHYS 205' }).click();
    // A finger opens the folder first, then the course.
    const folder = page.getByRole('button', { name: /^PHYS 205, .*Open the course$/ });
    const title = page.getByRole('heading', { name: 'PHYS 205', level: 1 });
    await folder.press('Enter');
    if (!(await title.isVisible())) await folder.press('Enter');
    await expect(title).toBeVisible();
    await page.getByRole('button', { name: 'Add mark' }).click();
    await page.getByLabel('Mark for Midterm, as a percentage').fill('80');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(/^20 of 25 points banked/)).toBeVisible();
  });

  test('the add button stays on screen above the menu bar on a phone', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone');
    await readOutline(page);
    const add = (await page.getByRole('button', { name: /^Add 4/ }).boundingBox())!;
    const bar = (await page.locator('.tab-bar').boundingBox())!;
    expect(add.y + add.height).toBeLessThanOrEqual(bar.y);
    expect(add.y).toBeGreaterThan(0);
  });
});

// F06: typed deadlines, read with no model at all.
test('typed deadlines are checked before they are added', async ({ page }) => {
  await page.goto('/plan');
  await box(page).fill('PHYS 205: Lab 4 writeup, Oct 22, 2h');
  await expect(page.getByText('One deadline per line.')).toBeVisible();
  await page.getByRole('button', { name: 'Read it', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check your list' })).toBeVisible();
  await expect(page.getByLabel('Date for Lab 4 writeup')).toHaveValue('2026-10-22');
  await expect(page.getByLabel('Course for Lab 4 writeup')).toContainText('PHYS 205');
  // The year was not written, so the check says it assumed one.
  await expect(page.getByText(/year assumed 2026/)).toBeVisible();
  await page.getByRole('button', { name: 'Add 1' }).click();
  await expect(page.getByText('1 item added.')).toBeVisible();
  await toSchedule(page);
  await expect(row(page, 'Lab 4 writeup')).toBeVisible();
});

// A school's calendar file becomes classes, not a term of loose events.
test('a pasted calendar file becomes a class in the week', async ({ page }) => {
  await page.goto('/plan');
  const event = (uid: string, name: string, day: string, rule = '') =>
    ['BEGIN:VEVENT', `UID:${uid}`, `SUMMARY:${name}`, 'LOCATION:H 535', `DTSTART;TZID=America/Toronto:${day}T083000`, `DTEND;TZID=America/Toronto:${day}T094500`, rule, 'END:VEVENT'].filter(Boolean);
  await box(page).fill(
    ['BEGIN:VCALENDAR', 'VERSION:2.0', ...event('1', 'MATH 205 LEC', '20261005', 'RRULE:FREQ=WEEKLY;COUNT=6'), ...event('2', 'MATH 205 LEC', '20261007', 'RRULE:FREQ=WEEKLY;COUNT=6'), ...event('3', 'Review session', '20261204'), 'END:VCALENDAR'].join('\n'),
  );
  await page.getByRole('button', { name: 'Read it', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Check your timetable' })).toBeVisible();
  await expect(page.getByLabel('Course for MATH 205 LEC, Mon, Wed')).toContainText('MATH 205');
  await page.getByRole('button', { name: 'Add 1 class and 1 event' }).click();
  await expect(page.getByText('1 class and 1 event added.')).toBeVisible();
  // Once under Monday and once under Wednesday.
  await expect(page.getByRole('complementary', { name: 'Every week' }).getByRole('button', { name: /^MATH 205 LEC/ })).toHaveCount(2);
});

// F07: repeating work shows every date before it writes any.
test('repeating work previews its dates, needs a day, and can be stopped', async ({ page }) => {
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Add repeating work' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Assembly lab');
  await expect(page.getByRole('heading', { name: 'Pick at least one day' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add items' })).toBeDisabled();
  await page.getByRole('button', { name: 'Tue', exact: true }).click();
  await page.getByLabel('Until').fill('2026-11-11');
  await expect(page.getByRole('heading', { name: '4 dates, Tue, Oct 20 to Tue, Nov 10' })).toBeVisible();
  await page.getByRole('button', { name: 'Add 4 items' }).click();
  await expect(page.getByText('4 items added for Assembly lab.')).toBeVisible();

  await page.getByRole('button', { name: /^Assembly lab/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Assembly lab' });
  await expect(sheet.getByText('Every Tue. 4 items, 0 done.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Stop repeating' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('Ended', { exact: true })).toBeVisible();
});

// Grades: decided points and what is outstanding, never a prediction.
test('grades show what is banked under the folder', async ({ page }) => {
  await page.goto('/plan');
  await expect(page.getByText('4.3 of 5 points banked')).toBeVisible();
});
