import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const required = {
  repository: [
    ['GITHUB_REPOSITORY', 'GitHub owner/repository'],
    ['IMAGE_REPOSITORY', 'Container image repository'],
    ['SONAR_HOST_URL', 'Reachable SonarQube base URL'],
  ],
  endpoints: [
    ['HEALTH_DEV_URL', 'Development health endpoint'],
    ['HEALTH_TEST_URL', 'Test health endpoint'],
    ['HEALTH_PROD_URL', 'Production health endpoint'],
    ['HEALTH_JENKINS_URL', 'Jenkins production job JSON endpoint'],
    ['HEALTH_SONAR_URL', 'SonarQube quality-gate endpoint'],
    ['HEALTH_REGISTRY_URL', 'Container registry repository endpoint'],
    ['HEALTH_PROMETHEUS_URL', 'Prometheus targets endpoint'],
    ['HEALTH_GRAFANA_URL', 'Grafana health endpoint'],
    ['HEALTH_K8S_DEV_URL', 'Development Kubernetes Deployment endpoint'],
    ['HEALTH_K8S_TEST_URL', 'Test Kubernetes Deployment endpoint'],
    ['HEALTH_K8S_PROD_URL', 'Production Kubernetes Deployment endpoint'],
  ],
};

export function validateReadiness(env = process.env) {
  const checks = Object.entries(required).flatMap(([group, entries]) => entries.map(([name, description]) => ({
    group,
    name,
    status: validateInput(name, env[name]?.trim()),
    description,
  })));
  const configured = checks.filter((check) => check.status === 'CONFIGURED').length;
  return { status: configured === checks.length ? 'READY' : 'INCOMPLETE', configured, total: checks.length, checks };
}

function validateInput(name, value) {
  if (!value) return 'MISSING';
  if (name === 'GITHUB_REPOSITORY') return /^[\w.-]+\/[\w.-]+$/.test(value) ? 'CONFIGURED' : 'INVALID';
  if (name === 'IMAGE_REPOSITORY') return /^(?:ghcr\.io|docker\.io)\/[a-z0-9._-]+\/[a-z0-9._/-]+$/.test(value) ? 'CONFIGURED' : 'INVALID';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? 'CONFIGURED' : 'INVALID';
  } catch {
    return 'INVALID';
  }
}

export function renderReadiness(report) {
  return [
    '# ReleaseDesk Setup Readiness',
    '',
    `Status: ${report.status}`,
    `Configured: ${report.configured}/${report.total}`,
    '',
    '| Group | Input | Status | Purpose |',
    '| --- | --- | --- | --- |',
    ...report.checks.map((check) => `| ${check.group} | ${check.name} | ${check.status} | ${check.description} |`),
    '',
    'Secret values are not inspected or stored by this check. Configure them only in GitHub, Jenkins, or Kubernetes secret stores. INVALID means the supplied non-secret value does not meet the expected format.',
  ].join('\n');
}

async function main() {
  const report = validateReadiness();
  mkdirSync('health-reports', { recursive: true });
  writeFileSync('health-reports/readiness.json', JSON.stringify(report, null, 2));
  writeFileSync('health-reports/readiness.md', renderReadiness(report));
  console.log(renderReadiness(report));
  process.exitCode = report.status === 'READY' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
