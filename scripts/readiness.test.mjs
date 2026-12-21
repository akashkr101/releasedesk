import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderReadiness, validateReadiness } from './readiness.mjs';

test('reports missing operator inputs without exposing values', () => {
  const report = validateReadiness({ GITHUB_REPOSITORY: 'owner/releasedesk', SECRET: 'do-not-print' });
  assert.equal(report.status, 'INCOMPLETE');
  assert.equal(report.checks.find((check) => check.name === 'GITHUB_REPOSITORY').status, 'CONFIGURED');
  assert.equal(renderReadiness(report).includes('do-not-print'), false);
});

test('accepts the existing production Kubernetes variable name', () => {
  const env = {
    GITHUB_REPOSITORY: 'owner/releasedesk',
    IMAGE_REPOSITORY: 'ghcr.io/owner/releasedesk',
    SONAR_HOST_URL: 'https://sonar.example.com',
    HEALTH_DEV_URL: 'https://dev.example.com/healthz',
    HEALTH_TEST_URL: 'https://test.example.com/healthz',
    HEALTH_PROD_URL: 'https://app.example.com/healthz',
    HEALTH_JENKINS_URL: 'https://jenkins.example.com/job/releasedesk/api/json',
    HEALTH_SONAR_URL: 'https://sonar.example.com/api/qualitygates/project_status?projectKey=releasedesk',
    HEALTH_REGISTRY_URL: 'https://hub.docker.com/v2/repositories/owner/releasedesk/',
    HEALTH_PROMETHEUS_URL: 'https://prometheus.example.com/api/v1/targets',
    HEALTH_GRAFANA_URL: 'https://grafana.example.com/api/health',
    HEALTH_K8S_DEV_URL: 'https://cluster.example.com/apis/apps/v1/namespaces/releasedesk-development/deployments/releasedesk',
    HEALTH_K8S_TEST_URL: 'https://cluster.example.com/apis/apps/v1/namespaces/releasedesk-test/deployments/releasedesk',
    HEALTH_K8S_PROD_URL: 'https://cluster.example.com/apis/apps/v1/namespaces/releasedesk-production/deployments/releasedesk',
  };
  assert.equal(validateReadiness(env).status, 'READY');
});

test('rejects malformed repositories, image names, and non-HTTPS endpoints', () => {
  const report = validateReadiness({
    GITHUB_REPOSITORY: 'not-a-repository',
    IMAGE_REPOSITORY: 'https://github.com/owner/repository.git',
    SONAR_HOST_URL: 'http://sonar.example.com',
  });
  assert.equal(report.checks.filter((check) => check.status === 'INVALID').length, 3);
});
