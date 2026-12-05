import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * One ordered journey through a brand-new HomeHub: first-run setup, everyday features, then pairing a
 * wall display and checking its restrictions. Test-only credentials live in this file; they exist only in the
 * throwaway data folder created for the run.
 */
const ADMIN_NAME = 'Pat';
const ADMIN_PASSWORD = 'e2e-only-password-1';
const ADMIN_PIN = '2468';

test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext();
  page = await ctx.newPage();
});
test.afterAll(async () => { await ctx.close(); });

const api = (p: Page, method: string, url: string, data?: unknown) =>
  p.request.fetch(url, { method, data, headers: { 'x-homehub': '1', origin: new URL(p.url()).origin } });

test('first-run setup wizard requires the setup code and creates the admin', async () => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to HomeHub' })).toBeVisible();

  await page.getByPlaceholder('12345678').fill('00000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByPlaceholder('The Rivera Family').fill('E2E Family');
  await page.getByPlaceholder('Alex').fill(ADMIN_NAME);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('input[type=password]').nth(0).fill(ADMIN_PASSWORD);
  await page.locator('input[type=password]').nth(1).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Finish setup' }).click();
  // Wrong code is rejected by the server.
  await expect(page.getByText('Setup code is incorrect', { exact: false })).toBeVisible();

  const code = fs.readFileSync(path.join(process.env.HOMEHUB_E2E_ROOT!, 'config', 'setup-code.txt'), 'utf8').trim();
  await page.goto('/');
  await page.getByPlaceholder('12345678').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByPlaceholder('The Rivera Family').fill('E2E Family');
  await page.getByPlaceholder('Alex').fill(ADMIN_NAME);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('input[type=password]').nth(0).fill(ADMIN_PASSWORD);
  await page.locator('input[type=password]').nth(1).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Finish setup' }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: new RegExp(`, ${ADMIN_NAME}$`) })).toBeVisible();
});

test('dashboard shows widgets and the navigation fits an iPad landscape screen', async () => {
  await expect(page.getByRole('heading', { name: 'Agenda' })).toBeVisible();
  const admin = page.locator('nav.rail a[href="/admin"]');
  await expect(admin).toBeVisible();
  const box = await admin.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(768);
});

test('quick add puts an item on the grocery list, grouped by aisle', async () => {
  await page.getByRole('button', { name: 'Quick add' }).click();
  await page.getByRole('button', { name: /Grocery/ }).click();
  await page.getByPlaceholder('Milk, eggs, batteries…').fill('bananas');
  await page.keyboard.press('Enter');
  await page.goto('/lists');
  await expect(page.getByRole('button', { name: 'bananas' })).toBeVisible();
  await expect(page.getByText('Produce', { exact: true })).toBeVisible();
});

test('creating a weekly event shows it on the calendar', async () => {
  await page.goto('/calendar');
  await page.getByRole('button', { name: 'Event', exact: true }).click();
  await page.getByPlaceholder('What’s happening?').fill('Piano lesson');
  await page.getByRole('combobox').filter({ hasText: 'Does not repeat' }).selectOption('weekly');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Event added')).toBeVisible();
  await expect(page.getByText('Piano lesson').first()).toBeVisible();
  const events = await (await api(page, 'GET', `/api/calendar/events?from=${Date.now() - 86400_000}&to=${Date.now() + 22 * 86400_000}`)).json() as { title: string }[];
  expect(events.filter((e) => e.title === 'Piano lesson').length).toBeGreaterThanOrEqual(3);
});

test('a short timer counts down and raises the alarm', async () => {
  await page.goto('/timers');
  await page.getByRole('button', { name: 'Custom' }).click();
  await page.getByPlaceholder('Cookies, laundry, homework…').fill('E2E timer');
  const nums = page.locator('.sheet input[type=number]');
  await nums.nth(1).fill('0');
  await nums.nth(2).fill('3');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Timer finished' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alertdialog')).toBeHidden();
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.getByRole('alertdialog')).toBeHidden();
});

test('admin sets a PIN and pairs a wall display that cannot reach admin', async ({ browser }) => {
  const me = await (await api(page, 'GET', '/api/auth/me')).json() as { auth: { member: { id: number } } };
  expect((await api(page, 'PUT', `/api/members/${me.auth.member.id}`, { pin: ADMIN_PIN })).ok()).toBeTruthy();

  await page.goto('/admin/devices');
  await page.getByRole('button', { name: 'Pair a display' }).click();
  await page.getByRole('button', { name: 'Get pairing code' }).click();
  const code = (await page.locator('.code-box').textContent())!.trim();
  expect(code).toMatch(/^\d{6}$/);

  const display = await browser.newContext();
  const d = await display.newPage();
  await d.goto('/display');
  await d.getByPlaceholder('6-digit pairing code').fill(code);
  await d.getByRole('button', { name: 'Pair display' }).click();
  await expect(d.getByRole('heading', { name: 'Agenda' })).toBeVisible();

  // Displays have no admin link and the API refuses admin calls.
  await expect(d.locator('nav.rail a[href="/admin"]')).toHaveCount(0);
  expect((await api(d, 'GET', '/api/system/status')).status()).toBe(403);

  // Changing display settings needs a grown-up unlock with the PIN.
  await d.goto('/settings');
  await d.getByRole('tab', { name: 'Dark', exact: true }).click();
  await expect(d.getByRole('heading', { name: 'Grown-up unlock' })).toBeVisible();
  for (const digit of ADMIN_PIN) await d.getByRole('button', { name: digit, exact: true }).click();
  await d.getByRole('button', { name: 'Enter', exact: true }).click();
  await expect(d.locator('html')).toHaveAttribute('data-theme', 'dark', { timeout: 5000 });
  await display.close();
});

test('household data export never contains password or PIN hashes', async () => {
  const res = await api(page, 'GET', '/api/system/export');
  const text = await res.text();
  expect(res.ok()).toBeTruthy();
  expect(text).toContain('E2E Family');
  expect(text).not.toMatch(/password_hash|pin_hash|scrypt\$/);
});
