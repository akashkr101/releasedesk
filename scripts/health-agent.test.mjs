import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDelivery, checkEndpoint, renderReport, reportIssue } from './health-agent.mjs';

const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data, text: async () => data });
const check = { name: 'App', variable: 'URL', kind: 'app' };

test('missing configuration is never reported healthy', async () => {
  assert.equal((await checkEndpoint(check, {})).status, 'UNCONFIGURED');
});
test('app requires successful response and expected body', async () => {
  assert.equal((await checkEndpoint(check, { URL: 'https://app.example/healthz' }, async () => response('ok'))).status, 'PASS');
  assert.equal((await checkEndpoint(check, { URL: 'https://app.example/healthz' }, async () => response('<html>login</html>'))).status, 'FAIL');
  assert.equal((await checkEndpoint(check, { URL: 'https://app.example/healthz' }, async () => response('no', 503))).status, 'FAIL');
});
test('errors and URL secrets are not leaked in reports', async () => {
  const result = await checkEndpoint(check, { URL: 'https://secret:password@app.example' }, async () => { throw new Error('private credential'); });
  assert.equal(result.status, 'FAIL');
  assert.doesNotMatch(renderReport([result], ''), /password|private credential/);
  assert.equal((await checkEndpoint(check, { URL: 'https://app.example/healthz' }, async () => { throw 'private failure'; })).status, 'FAIL');
});
test('authenticated probes reject cleartext HTTP and redirects are disabled', async () => {
  const authenticated = { ...check, auth: 'AUTH' };
  assert.equal((await checkEndpoint(authenticated, { URL: 'http://app.example', AUTH: 'Bearer secret' })).status, 'FAIL');
  await checkEndpoint(authenticated, { URL: 'https://app.example', AUTH: 'Bearer secret' }, async (_, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer secret');
    return response('ok');
  });
});
test('Sonar gate, Jenkins build, and Grafana database enforce their contracts', async () => {
  for (const [kind, healthy, unhealthy] of [
    ['sonar', { projectStatus: { status: 'OK' } }, { projectStatus: { status: 'ERROR' } }],
    ['jenkins', { lastCompletedBuild: { result: 'SUCCESS' } }, { lastCompletedBuild: { result: 'FAILURE' } }],
    ['grafana', { database: 'ok' }, { database: 'failing' }],
  ]) {
    assert.equal((await checkEndpoint({ ...check, kind }, { URL: 'https://tool.example' }, async () => response(healthy))).status, 'PASS');
    assert.equal((await checkEndpoint({ ...check, kind }, { URL: 'https://tool.example' }, async () => response(unhealthy))).status, 'FAIL');
  }
});
test('Prometheus rejects missing targets and down environments', async () => {
  const activeTargets = ['development', 'test', 'production'].map((name) => ({ labels: { service: 'releasedesk', namespace: `releasedesk-${name}` }, health: 'up' }));
  const probe = (targets) => checkEndpoint({ ...check, kind: 'prometheus' }, { URL: 'https://metrics.example' }, async () => response({ status: 'success', data: { activeTargets: targets } }));
  assert.equal((await probe(activeTargets)).status, 'PASS');
  assert.equal((await probe([])).status, 'FAIL');
  assert.equal((await probe([...activeTargets.slice(0, 2), { ...activeTargets[2], health: 'down' }])).status, 'FAIL');
});
test('Kubernetes requires current generation and fully available updated replicas', async () => {
  const deployment = { metadata: { name: 'releasedesk', generation: 4 }, spec: { replicas: 2 }, status: { observedGeneration: 4, availableReplicas: 2, updatedReplicas: 2 } };
  const probe = (data) => checkEndpoint({ ...check, kind: 'kubernetes' }, { URL: 'https://cluster.example' }, async () => response(data));
  assert.equal((await probe(deployment)).status, 'PASS');
  assert.equal((await probe({ ...deployment, status: { ...deployment.status, updatedReplicas: 1 } })).status, 'FAIL');
  assert.equal((await probe({})).status, 'FAIL');
});
test('delivery detects no runs, unsuccessful runs, and API errors', async () => {
  const env = { GITHUB_REPOSITORY: 'owner/repo', GH_TOKEN: 'test-token' };
  assert.equal((await checkDelivery({})).status, 'UNCONFIGURED');
  for (const [conclusion, expected] of [['success', 'PASS'], ['failure', 'FAIL'], ['cancelled', 'FAIL']]) {
    assert.equal((await checkDelivery(env, async () => response({ workflow_runs: [{ status: 'completed', event: 'push', conclusion }] }))).status, expected);
  }
  assert.equal((await checkDelivery(env, async () => response({ workflow_runs: [] }))).status, 'FAIL');
  assert.equal((await checkDelivery(env, async () => response({}, 403))).status, 'FAIL');
});
test('failure creates one issue, repeat failure updates, recovery closes', async () => {
  const env = { GITHUB_REPOSITORY: 'owner/repo', GH_TOKEN: 'test-token' };
  const failing = [{ name: 'App', status: 'FAIL', detail: 'unreachable' }];
  const report = renderReport(failing, '');
  const calls = [];
  let existing = [];
  const fetcher = async (url, options) => {
    calls.push({ url, ...options });
    return options.method ? response({}) : response(existing);
  };
  await reportIssue(failing, report, env, fetcher);
  assert.equal(calls.at(-1).method, 'POST');
  existing = [{ number: 7, body: report }];
  await reportIssue(failing, report, env, fetcher);
  assert.equal(calls.at(-1).method, 'PATCH');
  assert.ok(calls.at(-1).url.endsWith('/issues/7'));
  await reportIssue([{ name: 'App', status: 'PASS' }], 'Recovered', env, fetcher);
  assert.equal(JSON.parse(calls.at(-1).body).state, 'closed');
});
test('notification errors fail visibly instead of silently claiming delivery', async () => {
  await assert.rejects(reportIssue([{ status: 'FAIL' }], 'report', { GH_TOKEN: 'test', GITHUB_REPOSITORY: 'owner/repo' }, async () => response({}, 403)), /HTTP 403/);
});
test('Sonar native query is allowed, but query credentials are rejected', async () => {
  const sonar = { ...check, kind: 'sonar' };
  const fetcher = async () => response({ projectStatus: { status: 'OK' } });
  assert.equal((await checkEndpoint(sonar, { URL: 'https://sonar.example/api/qualitygates/project_status?projectKey=releasedesk' }, fetcher)).status, 'PASS');
  assert.equal((await checkEndpoint(sonar, { URL: 'https://sonar.example/api/qualitygates/project_status?projectKey=releasedesk&token=secret' }, fetcher)).status, 'FAIL');
});
test('changed failures comment once, unchanged hourly states do not spam comments', async () => {
  const previous = renderReport([{ name: 'App', status: 'FAIL', detail: 'unreachable' }], '');
  const changed = [{ name: 'App', status: 'UNCONFIGURED', detail: 'Set URL' }];
  const report = renderReport(changed, '');
  const calls = [];
  let issueBody = previous;
  const fetcher = async (url, options) => {
    calls.push({ url, ...options });
    if (!options.method) return response([{ number: 7, body: issueBody }]);
    if (options.method === 'PATCH') issueBody = JSON.parse(options.body).body;
    return response({});
  };
  const env = { GITHUB_REPOSITORY: 'owner/repo', GH_TOKEN: 'test-token' };
  await reportIssue(changed, report, env, fetcher);
  assert.equal(calls.filter((call) => call.url.endsWith('/comments')).length, 1);
  await reportIssue(changed, renderReport(changed, '', 'new hour'), env, fetcher);
  assert.equal(calls.filter((call) => call.url.endsWith('/comments')).length, 1);
});