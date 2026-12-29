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

test('live mode shows public workflow runs without sample deployment claims', async ({ page }) => {
  test.skip(process.env.VITE_GITHUB_REPOSITORY !== 'owner/releasedesk' || process.env.VITE_GITHUB_API_MODE === 'server', 'set public repository mode to run this case');
  await page.route('https://api.github.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      workflow_runs: [{
        id: 123,
        run_number: 42,
        name: 'Frontend CI and dev-test CD',
        head_sha: 'a7c92e1abcdef',
        head_branch: 'main',
        event: 'push',
        status: 'completed',
        conclusion: 'success',
        created_at: '2026-12-23T09:00:00Z',
        updated_at: '2026-12-23T09:03:42Z',
        actor: { login: 'akash' },
      }],
    }),
  }));
  await page.goto('/');
  await expect(page.getByText('Live public data', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Recent live GitHub Actions runs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Frontend CI and dev-test CD' })).toHaveAttribute('href', 'https://github.com/owner/releasedesk/actions/runs/123');
  await expect(page.getByText('Public GitHub Actions', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Filter environment' })).toHaveCount(0);
  await expect(page.getByText('Environment status is not connected')).toHaveCount(0);
});

test('server mode loads runs, checks, pull requests, and Jenkins without browser credentials', async ({ page }) => {
  test.skip(process.env.VITE_GITHUB_REPOSITORY !== 'owner/releasedesk' || process.env.VITE_GITHUB_API_MODE !== 'server', 'set server API mode to run this case');
  const browserAuthorizationHeaders: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) {
      browserAuthorizationHeaders.push(request.headers().authorization ?? '');
    }
  });
  const run = {
    id: 123,
    run_number: 42,
    name: 'Frontend CI and dev-test CD',
    head_sha: 'a7c92e1abcdef',
    head_branch: 'main',
    event: 'push',
    status: 'completed',
    conclusion: 'success',
    created_at: '2026-12-23T09:00:00Z',
    updated_at: '2026-12-23T09:03:42Z',
    actor: { login: 'akash' },
  };
  await page.route('**/api/runs', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ workflow_runs: [run] }),
  }));
  await page.route('**/api/runs/123/jobs', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ jobs: [{
      id: 81,
      name: 'Quality and browser tests',
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-23T09:00:00Z',
      html_url: 'https://github.com/owner/releasedesk/actions/runs/123/jobs/81',
    }] }),
  }));
  await page.route('**/api/pulls', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{
      number: 12,
      title: 'Add server integration',
      html_url: 'https://github.com/owner/releasedesk/pull/12',
      updated_at: '2026-12-23T09:00:00Z',
      user: { login: 'akash' },
      head: { ref: 'feature/api' },
      base: { ref: 'main' },
      state: 'open',
      merged_at: null,
    }]),
  }));
  await page.route('**/api/jenkins', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      name: 'Production',
      url: 'https://jenkins.example.com/job/production',
      builds: [
        { number: 8, displayName: '#8', url: 'https://jenkins.example.com/job/production/8', result: 'SUCCESS', building: false, timestamp: 1798016400000 },
        { number: 7, displayName: '#7', url: 'https://jenkins.example.com/job/production/7', result: 'FAILURE', building: false, timestamp: 1798012800000 },
      ],
    }),
  }));
  await page.route('**/api/environment', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      environment: 'test',
      status: 'healthy',
      applicationHealth: 'healthy',
      desiredReplicas: 2,
      readyReplicas: 2,
      updatedReplicas: 2,
      availableReplicas: 2,
      generation: 1,
      observedGeneration: 1,
      image: 'ghcr.io/owner/releasedesk@sha256:abc',
    }),
  }));

  await page.goto('/');
  await expect(page.getByText('Live server data', { exact: true })).toBeVisible();
  await expect(page.getByText('Server-side integrations', { exact: true })).toBeVisible();
  const environment = page.getByRole('region', { name: 'Live environment status' });
  await expect(environment.getByText('test', { exact: true })).toBeVisible();
  await expect(environment.getByText('2 / 2')).toBeVisible();
  await page.getByRole('button', { name: 'Checks' }).click();
  await expect(page.getByText('Quality and browser tests', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Pull requests' }).click();
  await expect(page.getByRole('link', { name: 'Add server integration' })).toHaveAttribute('href', 'https://github.com/owner/releasedesk/pull/12');
  const jenkins = page.getByRole('region', { name: 'Jenkins status' });
  await expect(jenkins.getByText('Recent production promotions', { exact: true })).toBeVisible();
  await expect(jenkins.getByRole('link', { name: 'Open Jenkins build #8' })).toHaveAttribute('href', 'https://jenkins.example.com/job/production/8');
  await expect(jenkins.getByRole('link', { name: 'Open Jenkins build #7' })).toHaveAttribute('href', 'https://jenkins.example.com/job/production/7');
  await expect(jenkins.getByText('SUCCESS', { exact: true })).toBeVisible();
  await expect(jenkins.getByText('FAILURE', { exact: true })).toBeVisible();
  expect(browserAuthorizationHeaders.length).toBeGreaterThan(0);
  expect(browserAuthorizationHeaders.every((header) => header === '')).toBeTruthy();
});