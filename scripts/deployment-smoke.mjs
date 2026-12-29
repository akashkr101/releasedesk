import { pathToFileURL } from 'node:url';

const timeoutMs = 10000;
const maxBodyLength = 1024 * 1024;

export function validateDeploymentSmokeUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('DEPLOYMENT_SMOKE_URL must be a valid HTTPS base URL.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('DEPLOYMENT_SMOKE_URL must use HTTPS and contain no credentials, query, or fragment.');
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url;
}

async function requestText(url, headers, fetcher) {
  let response;
  try {
    response = await fetcher(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new Error(`External deployment smoke request failed: ${url.pathname || '/'}.`);
  }
  if (!response.ok) throw new Error(`External deployment smoke request returned HTTP ${response.status}: ${url.pathname || '/'}.`);
  const body = await response.text();
  if (body.length > maxBodyLength) throw new Error('External deployment smoke response exceeded the size limit.');
  return body;
}

export async function runDeploymentSmoke(baseUrl, bearerToken = '', fetcher = fetch) {
  const base = validateDeploymentSmokeUrl(baseUrl);
  if (/[\r\n]/.test(bearerToken)) throw new Error('Deployment smoke token contains invalid characters.');
  const headers = bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {};
  const prefix = base.pathname === '/' ? '' : base.pathname;
  const healthUrl = new URL(`${prefix}/healthz`, base.origin);
  const appUrl = new URL(`${prefix}/`, base.origin);

  const health = await requestText(healthUrl, headers, fetcher);
  if (health.trim() !== 'ok') throw new Error('External application health endpoint returned an unexpected response.');
  const html = await requestText(appUrl, headers, fetcher);
  if (!html.includes('<div id="root">')) throw new Error('External application did not return the expected frontend document.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runDeploymentSmoke(process.env.DEPLOYMENT_SMOKE_URL, process.env.DEPLOYMENT_SMOKE_BEARER_TOKEN)
    .then(() => console.log('External deployment health and frontend smoke checks passed.'))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
