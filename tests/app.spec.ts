import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

test('overview renders and fits the viewport', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Delivery overview' })).toBeVisible();
  await expect(page).toHaveTitle('ReleaseDesk | Delivery overview');
  await expect(page.getByText('Sample data', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('table', { name: 'Recent pipeline runs' })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.evaluate(() => document.fonts.ready);
  mkdirSync('docs/screenshots', { recursive: true });
  await page.screenshot({ path: `docs/screenshots/app-${testInfo.project.name}.png`, fullPage: false, animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('filters, searches, and opens release details', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.getByRole('group', { name: 'Filter environment' }).getByRole('button', { name: 'Production', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Filter environment' }).getByRole('button', { name: 'Production', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('textbox', { name: 'Search pipeline runs' }).fill('v1.4.0');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'View run 246' }).click();
  await expect(page.getByRole('dialog')).toContainText('Jenkins');
  await page.screenshot({ path: `docs/screenshots/run-details-${testInfo.project.name}.png`, fullPage: false });
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('textbox', { name: 'Search pipeline runs' }).fill('does-not-exist');
  await expect(page.getByText('No pipeline runs match your filters.')).toBeVisible();
});

test('navigation and environment cards work', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Watch changes move from a commit to a live website.')).toBeVisible();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Toolchain' }).click();
  await expect(page.getByRole('heading', { name: 'Toolchain', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('ReleaseDesk | Toolchain');
  await expect(page.getByText('Prometheus + Grafana', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Environments' }).click();
  await page.getByRole('button', { name: /Production Stable|Stable Production/ }).click();
  await expect(page.getByRole('heading', { name: 'Pipelines', exact: true })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(2);
});