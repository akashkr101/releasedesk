import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDeploymentSmoke, validateDeploymentSmokeUrl } from './deployment-smoke.mjs';

test('accepts HTTPS base URLs and rejects unsafe smoke endpoints', () => {
  assert.equal(validateDeploymentSmokeUrl('https://releasedesk.example.com/app/').href, 'https://releasedesk.example.com/app');
  for (const url of [
    'http://releasedesk.example.com',
    'not a url',
    'https://user:password@releasedesk.example.com',
    'https://releasedesk.example.com?token=private',
    'https://releasedesk.example.com/#fragment',
  ]) {
    assert.throws(() => validateDeploymentSmokeUrl(url), /HTTPS/);
  }
});

test('checks external health and frontend routes without following redirects or exposing credentials', async () => {
  const calls = [];
  await runDeploymentSmoke('https://releasedesk.example.com/app', 'smoke-token', async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(calls.length === 1 ? 'ok' : '<div id="root"></div>', { status: 200 });
  });
  assert.deepEqual(calls.map(({ url }) => url), [
    'https://releasedesk.example.com/app/healthz',
    'https://releasedesk.example.com/app/',
  ]);
  assert.ok(calls.every(({ options }) => options.redirect === 'error'));
  assert.ok(calls.every(({ options }) => options.headers.Authorization === 'Bearer smoke-token'));
});

test('fails visibly when external health or frontend checks do not pass', async () => {
  await assert.rejects(
    runDeploymentSmoke('https://releasedesk.example.com', '', async () => new Response('bad', { status: 503 })),
    /HTTP 503/,
  );
  await assert.rejects(
    runDeploymentSmoke('https://releasedesk.example.com', '', async () => new Response('not healthy', { status: 200 })),
    /health endpoint returned an unexpected response/,
  );
  await assert.rejects(
    runDeploymentSmoke('https://releasedesk.example.com', '', async (url) => new Response(
      url.pathname.endsWith('/healthz') ? 'ok' : '<html></html>',
      { status: 200 },
    )),
    /expected frontend document/,
  );
});
