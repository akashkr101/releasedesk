import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiServer } from './server.mjs';

async function withServer(handler, env, fetcher, kubernetesGetter) {
  const server = createApiServer(env, fetcher, kubernetesGetter);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    return await handler(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

const okJson = (body) => new Response(JSON.stringify(body), { status: 200 });

test('health endpoint is local and read-only', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(`${base}/api/health`, { method: 'POST' })).status, 405);
  }, {});
});

test('GitHub endpoints use only configured repository and keep token server-side', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url: String(url), options });
    return okJson({ workflow_runs: [] });
  };
  await withServer(async (base) => {
    const runs = await fetch(`${base}/api/runs`);
    assert.deepEqual(await runs.json(), { workflow_runs: [] });
    const cachedRuns = await fetch(`${base}/api/runs`);
    assert.equal(cachedRuns.headers.get('x-releasedesk-cache'), 'HIT');
    assert.deepEqual(await cachedRuns.json(), { workflow_runs: [] });
    const pulls = await fetch(`${base}/api/pulls`);
    assert.deepEqual(await pulls.json(), { workflow_runs: [] });
    await fetch(`${base}/api/runs/123/jobs`);
  }, { GITHUB_REPOSITORY: 'owner/private-repo', GITHUB_TOKEN: 'private-test-token' }, fetcher);

  assert.deepEqual(calls.map(({ url }) => url), [
    'https://api.github.com/repos/owner/private-repo/actions/workflows/ci-cd.yml/runs?per_page=20',
    'https://api.github.com/repos/owner/private-repo/pulls?state=all&per_page=20',
    'https://api.github.com/repos/owner/private-repo/actions/runs/123/jobs?per_page=100',
  ]);
  assert.ok(calls.every(({ options }) => options.headers.Authorization === 'Bearer private-test-token'));
  assert.ok(calls.every(({ options }) => options.redirect === 'error'));
});

test('rejects invalid repository configuration and unknown routes', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/runs`);
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /GITHUB_REPOSITORY/);
    assert.equal((await fetch(`${base}/api/arbitrary`)).status, 503);
  }, { GITHUB_REPOSITORY: 'owner/repo?token=secret' });
});

test('Jenkins endpoint restricts its target to configured HTTPS URL and job', async () => {
  const calls = [];
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/jenkins`);
    assert.deepEqual(await response.json(), { name: 'ReleaseDesk', builds: [] });
  }, {
    GITHUB_REPOSITORY: 'owner/repo',
    JENKINS_URL: 'https://jenkins.example.com',
    JENKINS_JOB: 'folder/ReleaseDesk',
    JENKINS_USER: 'reader',
    JENKINS_TOKEN: 'jenkins-test-token',
  }, async (url, options) => {
    calls.push({ url: new URL(url), options });
    return okJson({ name: 'ReleaseDesk', builds: [] });
  });

  assert.equal(calls[0].url.origin, 'https://jenkins.example.com');
  assert.equal(calls[0].url.pathname, '/job/folder/job/ReleaseDesk/api/json');
  assert.equal(calls[0].url.searchParams.get('tree'), 'name,url,color,builds[number,displayName,url,result,building,timestamp,duration]{0,10}');
  assert.equal(calls[0].options.headers.Authorization, `Basic ${Buffer.from('reader:jenkins-test-token').toString('base64')}`);
  assert.equal(calls[0].options.redirect, 'error');
});

test('does not expose upstream bodies, authorization values, or allow redirects', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/runs`);
    assert.equal(response.status, 502);
    const body = await response.text();
    assert.doesNotMatch(body, /private-test-token|upstream-password/);
    assert.match(body, /unavailable/);
  }, { GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'private-test-token' }, async () => {
    throw new Error('upstream-password and private-test-token');
  });
});

test('turns GitHub API rate limits into a sanitized retryable response', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/runs`);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '30');
    assert.match((await response.json()).error, /rate limit reached/);
  }, { GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'private-test-token' }, async () => new Response(
    'private upstream detail',
    { status: 403, headers: { 'x-ratelimit-remaining': '0', 'retry-after': '30' } },
  ));
});

test('returns read-only Kubernetes deployment and application health status with short caching', async () => {
  const kubernetesCalls = [];
  const deployment = {
    metadata: { generation: 4 },
    spec: {
      replicas: 2,
      template: { spec: { containers: [{ name: 'frontend', image: 'ghcr.io/owner/releasedesk@sha256:abc' }] } },
    },
    status: { observedGeneration: 4, readyReplicas: 2, updatedReplicas: 2, availableReplicas: 2, conditions: [] },
  };
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/environment`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-releasedesk-cache'), 'MISS');
    assert.deepEqual(await response.json(), {
      environment: 'test',
      status: 'healthy',
      applicationHealth: 'healthy',
      desiredReplicas: 2,
      readyReplicas: 2,
      updatedReplicas: 2,
      availableReplicas: 2,
      generation: 4,
      observedGeneration: 4,
      image: 'ghcr.io/owner/releasedesk@sha256:abc',
    });

    const cached = await fetch(`${base}/api/environment`);
    assert.equal(cached.headers.get('x-releasedesk-cache'), 'HIT');
  }, {
    GITHUB_REPOSITORY: 'owner/repo',
    KUBERNETES_API_HOST: 'kubernetes.default.svc',
    KUBERNETES_NAMESPACE: 'releasedesk-test',
  }, async () => new Response('ok', { status: 200 }), async (path) => {
    kubernetesCalls.push(path);
    return deployment;
  });
  assert.deepEqual(kubernetesCalls, ['/apis/apps/v1/namespaces/releasedesk-test/deployments/releasedesk']);
});

test('marks an expired rollout and failing app health degraded', async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/environment`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, 'degraded');
    assert.equal(body.applicationHealth, 'unhealthy');
    assert.equal(body.readyReplicas, 0);
  }, {
    GITHUB_REPOSITORY: 'owner/repo',
    KUBERNETES_API_HOST: 'kubernetes.default.svc',
    KUBERNETES_NAMESPACE: 'releasedesk-production',
  }, async () => new Response('down', { status: 503 }), async () => ({
    metadata: { generation: 2 },
    spec: { replicas: 2 },
    status: {
      observedGeneration: 2,
      readyReplicas: 0,
      updatedReplicas: 2,
      availableReplicas: 0,
      conditions: [{ type: 'Progressing', status: 'False', reason: 'ProgressDeadlineExceeded' }],
    },
  }));
});
