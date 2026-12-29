import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSonarConfiguration } from './sonar-preflight.mjs';

test('accepts an HTTPS SonarQube host and token', () => {
  assert.deepEqual(validateSonarConfiguration({
    SONAR_HOST_URL: 'https://sonar.example.com',
    SONAR_TOKEN: 'test-token',
  }), []);
});

test('reports missing configuration without printing or exposing token values', () => {
  assert.deepEqual(validateSonarConfiguration({}), [
    'Set the SONAR_HOST_URL repository variable to your reachable SonarQube HTTPS URL.',
    'Set SONAR_TOKEN as a repository secret using a SonarQube project-analysis token.',
  ]);
  assert.deepEqual(validateSonarConfiguration({
    SONAR_HOST_URL: 'https://sonar.example.com',
    SONAR_TOKEN: '  ',
  }), ['Set SONAR_TOKEN as a repository secret using a SonarQube project-analysis token.']);
});

test('rejects cleartext, malformed, credentialed, and query-bearing host URLs', () => {
  for (const [url, message] of [
    ['http://sonar.example.com', 'SONAR_HOST_URL must be an HTTPS base URL without credentials, query parameters, or a fragment.'],
    ['not a url', 'SONAR_HOST_URL must be a valid HTTPS base URL.'],
    ['https://user:password@sonar.example.com', 'SONAR_HOST_URL must be an HTTPS base URL without credentials, query parameters, or a fragment.'],
    ['https://sonar.example.com?token=private', 'SONAR_HOST_URL must be an HTTPS base URL without credentials, query parameters, or a fragment.'],
    ['https://sonar.example.com/#fragment', 'SONAR_HOST_URL must be an HTTPS base URL without credentials, query parameters, or a fragment.'],
  ]) {
    assert.deepEqual(validateSonarConfiguration({
      SONAR_HOST_URL: url,
      SONAR_TOKEN: 'test-token',
    }), [message]);
  }
});
