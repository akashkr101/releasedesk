import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const marker = '<!-- releasedesk-health-agent -->';
const timeoutMs = 15000;

export async function getJson(url, headers = {}, fetcher = fetch) {
  const response = await fetcher(url, { headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function checkEndpoint(check, env = process.env, fetcher = fetch) {
  const url = env[check.variable];
  if (!url) return { name: check.name, status: 'UNCONFIGURED', detail: `Set ${check.variable}` };
  try {
    const parsed = new URL(url);
    const sonarQuery = check.kind === 'sonar' && [...parsed.searchParams.keys()].every((key) => key === 'projectKey') && parsed.searchParams.getAll('projectKey').length === 1 && /^[\w.:-]+$/.test(parsed.searchParams.get('projectKey') ?? '');
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || (parsed.search && !sonarQuery) || parsed.hash) {
      throw new Error('Use an HTTP(S) URL without credentials, query, or fragment');
    }
    const headers = {};
    if (check.auth && env[check.auth]) {
      if (parsed.protocol !== 'https:') throw new Error('Authenticated probes require HTTPS');
      headers.Authorization = env[check.auth];
    }
    const response = await fetcher(url, { headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (check.kind === 'app' && (await response.text()).trim() !== 'ok') throw new Error('Expected healthz body: ok');
    if (check.kind === 'sonar') {
      const body = await response.json();
      if (body.projectStatus?.status !== 'OK') throw new Error('SonarQube quality gate is not OK');
    }
    if (check.kind === 'jenkins') {
      const body = await response.json();
      if (!body.lastCompletedBuild || body.lastCompletedBuild.result !== 'SUCCESS') throw new Error('Latest completed production build is absent or not SUCCESS');
    }
    if (check.kind === 'grafana') {
      if ((await response.json()).database !== 'ok') throw new Error('Grafana database health is not ok');
    }
    if (check.kind === 'prometheus') {
      const body = await response.json();
      const targets = body.data?.activeTargets?.filter((target) => target.labels?.service === 'releasedesk') ?? [];
      const namespaces = ['releasedesk-development', 'releasedesk-test', 'releasedesk-production'];
      if (body.status !== 'success' || namespaces.some((namespace) => !targets.some((target) => target.labels.namespace === namespace)) || targets.some((target) => target.health !== 'up')) {
        throw new Error('ReleaseDesk scrape targets missing or down; all three environment namespaces are required');
      }
    }
    if (check.kind === 'kubernetes') {
      const body = await response.json();
      if (body.metadata?.name !== 'releasedesk' || !(body.spec?.replicas > 0) || !(body.status?.observedGeneration >= body.metadata?.generation) || !(body.status?.availableReplicas >= body.spec.replicas) || !(body.status?.updatedReplicas >= body.spec.replicas)) {
        throw new Error('Deployment missing, stale, unavailable, or not fully updated');
      }
    }
    return { name: check.name, status: 'PASS', detail: 'Health contract passed' };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    return { name: check.name, status: 'FAIL', detail: message.startsWith('HTTP ') ? message : 'Health contract failed or endpoint unreachable; inspect service privately' };
  }
}

export const endpoints = [
  { name: 'Development application', variable: 'HEALTH_DEV_URL', kind: 'app' },
  { name: 'Test application', variable: 'HEALTH_TEST_URL', kind: 'app' },
  { name: 'Production application', variable: 'HEALTH_PROD_URL', kind: 'app' },
  { name: 'Production Jenkins job', variable: 'HEALTH_JENKINS_URL', kind: 'jenkins', auth: 'HEALTH_JENKINS_AUTH' },
  { name: 'SonarQube quality gate', variable: 'HEALTH_SONAR_URL', kind: 'sonar', auth: 'HEALTH_SONAR_AUTH' },
  { name: 'GitHub Container Registry repository', variable: 'HEALTH_REGISTRY_URL', kind: 'http', auth: 'HEALTH_REGISTRY_AUTH' },
  { name: 'Prometheus application targets', variable: 'HEALTH_PROMETHEUS_URL', kind: 'prometheus', auth: 'HEALTH_PROMETHEUS_AUTH' },
  { name: 'Grafana health', variable: 'HEALTH_GRAFANA_URL', kind: 'grafana', auth: 'HEALTH_GRAFANA_AUTH' },
  ...['DEV', 'TEST', 'PROD'].map((name) => ({ name: `${name} Kubernetes deployment`, variable: `HEALTH_K8S_${name}_URL`, kind: 'kubernetes', auth: `HEALTH_K8S_${name}_AUTH` })),
];

export async function checkDelivery(env = process.env, fetcher = fetch) {
  const name = 'GitHub Actions main delivery';
  if (!env.GITHUB_REPOSITORY || !env.GH_TOKEN) return { name, status: 'UNCONFIGURED', detail: 'Requires GitHub repository and Actions-read token' };
  try {
    const data = await getJson(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/ci-cd.yml/runs?branch=main&per_page=30`, { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json' }, fetcher);
    const completed = data.workflow_runs?.find((run) => run.status === 'completed' && run.event !== 'pull_request');
    if (!completed) return { name, status: 'FAIL', detail: 'No completed main delivery run found in latest 30 runs' };
    return { name, status: completed.conclusion === 'success' ? 'PASS' : 'FAIL', detail: `Latest completed delivery: ${completed.conclusion}` };
  } catch {
    return { name, status: 'FAIL', detail: 'Cannot read delivery status; check permissions and GitHub availability' };
  }
}

export function renderReport(results, runUrl, timestamp = new Date().toISOString()) {
  const escape = (value) => String(value).replace(/[|\r\n<>]/g, ' ');
  const state = createHash('sha256').update(JSON.stringify(results)).digest('hex');
  return `${marker}\n<!-- health-state:${state} -->\n# ReleaseDesk Health Report\n\nChecked: ${timestamp}\n\n${runUrl ? `[Workflow run](${runUrl})\n\n` : ''}| Check | Status | Detail |\n| --- | --- | --- |\n${results.map((item) => `| ${escape(item.name)} | ${escape(item.status)} | ${escape(item.detail)} |`).join('\n')}\n\nRead-only checks; not proof of complete application correctness. UNCONFIGURED is not healthy. See docs/HEALTH-AGENT.md.\n`;
}

export async function reportIssue(results, report, env = process.env, fetcher = fetch) {
  if (!env.GH_TOKEN || !/^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY ?? '')) throw new Error('Reporting requires a GitHub token and repository');
  const base = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}`;
  const headers = { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' };
  let issue;
  for (let page = 1; page <= 10; page++) {
    const issues = await getJson(`${base}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100&page=${page}`, headers, fetcher);
    issue = issues.find((item) => !item.pull_request && item.body?.startsWith(marker));
    if (issue || issues.length < 100) break;
    if (page === 10) throw new Error('Issue lookup limit reached; refusing to create duplicate');
  }
  const failed = results.some((item) => item.status !== 'PASS');
  async function send(path, method, body) {
    const response = await fetcher(`${base}${path}`, { method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`GitHub reporting HTTP ${response.status}`);
  }
  if (failed) {
    if (issue) {
      const state = report.match(/<!-- health-state:[a-f0-9]+ -->/)?.[0];
      if (state && !issue.body.includes(state)) await send(`/issues/${issue.number}/comments`, 'POST', { body: `Health check state changed.\n\n${report}` });
      await send(`/issues/${issue.number}`, 'PATCH', { body: report });
    }
    else await send('/issues', 'POST', { title: '[ReleaseDesk] Health checks need attention', body: report });
  } else if (issue) {
    await send(`/issues/${issue.number}/comments`, 'POST', { body: `All configured and required checks recovered.\n\n${report}` });
    await send(`/issues/${issue.number}`, 'PATCH', { state: 'closed', state_reason: 'completed', body: report });
  }
}

async function main() {
  const results = [];
  const commandEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('HEALTH_') && !['GH_TOKEN', 'GITHUB_TOKEN'].includes(key)));
  const commands = ['lint', 'test:coverage', 'jenkins:test', 'build', 'test:e2e'];
  if (process.argv.includes('--bootstrap-failure')) {
    results.push({ name: 'Health runner preparation', status: 'FAIL', detail: 'Dependency installation, checker self-test, browser setup, or earlier runner step failed; see workflow logs' });
  } else {
    for (const command of commands) {
      const run = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', command], { encoding: 'utf8', timeout: 240000, shell: process.platform === 'win32', maxBuffer: 8 * 1024 * 1024, env: { ...commandEnv, CI: 'true' } });
      results.push({ name: `Project ${command}`, status: run.status === 0 && !run.error ? 'PASS' : 'FAIL', detail: run.status === 0 && !run.error ? 'Command succeeded' : 'Command failed or timed out; reproduce locally with the documented command' });
    }
    const audit = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['audit', '--audit-level=high'], { encoding: 'utf8', timeout: 120000, shell: process.platform === 'win32', env: commandEnv });
    results.push({ name: 'npm HIGH/CRITICAL audit', status: audit.status === 0 && !audit.error ? 'PASS' : 'FAIL', detail: audit.status === 0 && !audit.error ? 'No blocking npm advisories' : 'Audit failed; check advisories or registry connectivity' });
    results.push(await checkDelivery());
    results.push(...await Promise.all(endpoints.map((check) => checkEndpoint(check))));
  }
  const runUrl = process.env.GITHUB_RUN_ID ? `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : '';
  const report = renderReport(results, runUrl);
  mkdirSync('health-reports', { recursive: true });
  writeFileSync('health-reports/latest.md', report);
  writeFileSync('health-reports/latest.json', JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  console.log(report);
  if (process.env.HEALTH_REPORT_ISSUE === 'true') await reportIssue(results, report);
  process.exitCode = results.some((item) => item.status !== 'PASS') ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error('Health agent failed, including possible notification failure. Check runner configuration and GitHub permissions.'); process.exitCode = 1; });
}