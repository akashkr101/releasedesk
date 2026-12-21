import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

mkdirSync('docs/screenshots', { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(resolve('docs/illustrated-guide.html')).href);
  for (const section of ['architecture', 'github', 'actions', 'sonar', 'dockerhub', 'jenkins', 'monitoring']) {
    await page.locator(`#${section}`).screenshot({ path: `docs/screenshots/guide-${section}.png` });
  }
  console.log('Captured 7 labeled SOP illustrations.');
} finally {
  await browser.close();
}