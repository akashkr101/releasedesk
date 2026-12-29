import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

function configuredJenkinsUrl(value) {
  if (!value) throw new Error('Set JENKINS_URL to a trusted Jenkins controller before linting.');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('JENKINS_URL must be a valid HTTPS base URL.');
  }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('JENKINS_URL must use HTTPS (except loopback) and contain no credentials, query, or fragment.');
  }
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

function authorization(env) {
  if (Boolean(env.JENKINS_USER) !== Boolean(env.JENKINS_TOKEN)) {
    throw new Error('Configure both JENKINS_USER and JENKINS_TOKEN, or leave both unset.');
  }
  return env.JENKINS_USER
    ? `Basic ${Buffer.from(`${env.JENKINS_USER}:${env.JENKINS_TOKEN}`).toString('base64')}`
    : '';
}

export async function lintJenkinsfile(source, env = process.env, fetcher = fetch) {
  if (!source.trim()) throw new Error('Jenkinsfile is empty.');
  const baseUrl = configuredJenkinsUrl(env.JENKINS_URL);
  const lintUrl = new URL('pipeline-model-converter/validate', baseUrl);
  const auth = authorization(env);
  const headers = auth ? { Authorization: auth } : {};
  const options = { redirect: 'error', signal: AbortSignal.timeout(15000) };

  const crumbResponse = await fetcher(new URL('crumbIssuer/api/json', baseUrl), {
    ...options,
    headers,
  });
  let crumbHeaders = {};
  if (crumbResponse.status === 200) {
    let crumb;
    try {
      crumb = await crumbResponse.json();
    } catch {
      throw new Error('Jenkins returned invalid CSRF crumb data.');
    }
    if (typeof crumb.crumbRequestField !== 'string' || !/^[A-Za-z0-9-]+$/.test(crumb.crumbRequestField) ||
        typeof crumb.crumb !== 'string' || !crumb.crumb) {
      throw new Error('Jenkins returned an unexpected CSRF crumb response.');
    }
    crumbHeaders = { [crumb.crumbRequestField]: crumb.crumb };
  } else if (crumbResponse.status !== 404) {
    throw new Error(`Could not obtain the Jenkins CSRF crumb (HTTP ${crumbResponse.status}).`);
  }

  const form = new URLSearchParams({ jenkinsfile: source });
  const response = await fetcher(lintUrl, {
    ...options,
    method: 'POST',
    headers: {
      ...headers,
      ...crumbHeaders,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'text/plain',
    },
    body: form,
  });
  const result = (await response.text()).trim();
  if (!response.ok || !/^Jenkinsfile successfully validated\.?$/i.test(result)) {
    throw new Error(`Jenkinsfile validation failed (HTTP ${response.status}): ${result || 'controller returned no diagnostics'}`);
  }
  return result;
}

async function main() {
  const source = await readFile(process.env.JENKINSFILE_PATH || 'Jenkinsfile', 'utf8');
  console.log(await lintJenkinsfile(source));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Jenkinsfile validation failed.');
    process.exitCode = 1;
  });
}
