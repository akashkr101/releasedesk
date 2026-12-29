import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintJenkinsfile } from './jenkinsfile-lint.mjs';

const env = {
  JENKINS_URL: 'https://jenkins.example.com/',
  JENKINS_USER: 'pipeline-reader',
  JENKINS_TOKEN: 'private-token',
};

test('obtains a CSRF crumb and submits the Jenkinsfile to the controller linter', async () => {
  const requests = [];
  const result = await lintJenkinsfile('pipeline { agent any }', env, async (url, options) => {
    requests.push({ url: new URL(url), options });
    if (requests.length === 1) {
      return new Response(JSON.stringify({ crumbRequestField: 'Jenkins-Crumb', crumb: 'crumb-value' }), { status: 200 });
    }
    return new Response('Jenkinsfile successfully validated.', { status: 200 });
  });

  assert.equal(result, 'Jenkinsfile successfully validated.');
  assert.equal(requests[0].url.pathname, '/crumbIssuer/api/json');
  assert.equal(requests[1].url.pathname, '/pipeline-model-converter/validate');
  assert.equal(requests[1].options.method, 'POST');
  assert.equal(requests[1].options.headers.Authorization, `Basic ${Buffer.from('pipeline-reader:private-token').toString('base64')}`);
  assert.equal(requests[1].options.headers['Jenkins-Crumb'], 'crumb-value');
  assert.equal(new URLSearchParams(requests[1].options.body).get('jenkinsfile'), 'pipeline { agent any }');
  assert.equal(requests[1].options.redirect, 'error');
});

test('supports controllers without a crumb endpoint and reports Jenkins syntax diagnostics', async () => {
  let postRequest;
  await assert.rejects(
    lintJenkinsfile('pipeline { invalid }', { JENKINS_URL: 'http://localhost:8080' }, async (url, options) => {
      if (new URL(url).pathname.endsWith('/crumbIssuer/api/json')) return new Response('', { status: 404 });
      postRequest = options;
      return new Response('WorkflowScript: 1: Invalid section', { status: 400 });
    }),
    /Jenkinsfile validation failed \(HTTP 400\): WorkflowScript: 1: Invalid section/,
  );
  assert.equal(postRequest.headers.Authorization, undefined);
});

test('rejects unsafe controller URLs and incomplete credentials before network access', async () => {
  const neverFetch = async () => { throw new Error('network should not be used'); };
  await assert.rejects(lintJenkinsfile('pipeline {}', { JENKINS_URL: 'http://jenkins.example.com' }, neverFetch), /must use HTTPS/);
  await assert.rejects(lintJenkinsfile('pipeline {}', { JENKINS_URL: 'https://user:pass@jenkins.example.com' }, neverFetch), /no credentials/);
  await assert.rejects(lintJenkinsfile('pipeline {}', { ...env, JENKINS_TOKEN: '' }, neverFetch), /Configure both/);
  await assert.rejects(lintJenkinsfile('', env, neverFetch), /Jenkinsfile is empty/);
});

test('does not silently accept a Jenkins response that is not a successful validation', async () => {
  let calls = 0;
  await assert.rejects(
    lintJenkinsfile('pipeline {}', { JENKINS_URL: env.JENKINS_URL }, async () => {
      calls += 1;
      return calls === 1
        ? new Response('', { status: 404 })
        : new Response('authentication required', { status: 200 });
    }),
    /Jenkinsfile validation failed/,
  );
});
