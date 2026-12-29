import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { pathToFileURL } from 'node:url';

const timeoutMs = 15000;
const apiVersion = '2022-11-28';
const maxUpstreamBytes = 1024 * 1024;

class ApiError extends Error {
  constructor(status, message, retryAfterSeconds) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function validRepository(value) {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value ?? '');
}

function configuredJenkinsUrl(env) {
  const value = env.JENKINS_URL?.trim();
  if (!value) throw new ApiError(503, 'Jenkins integration is not configured.');

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ApiError(503, 'JENKINS_URL must be a valid HTTPS base URL.');
  }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
      url.username || url.password || url.search || url.hash) {
    throw new ApiError(503, 'JENKINS_URL must use HTTPS and contain no credentials, query, or fragment.');
  }
  return url;
}

async function readUpstream(response, service) {
  if (!response.ok) {
    const rateLimited = response.status === 429 ||
      (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
    if (rateLimited) {
      const retryAfter = response.headers.get('retry-after');
      const resetAt = Number(response.headers.get('x-ratelimit-reset'));
      const parsedRetry = retryAfter && /^\d+$/.test(retryAfter)
        ? Number(retryAfter)
        : Number.isFinite(resetAt) && resetAt > 0
          ? Math.ceil(resetAt - Date.now() / 1000)
          : 60;
      const retryAfterSeconds = Math.max(1, Math.min(parsedRetry, 3600));
      throw new ApiError(429, `${service} rate limit reached; retry after ${retryAfterSeconds} seconds.`, retryAfterSeconds);
    }
    throw new ApiError(response.status, `${service} returned HTTP ${response.status}; verify server-side access and read permissions.`);
  }
  try {
    return await response.json();
  } catch {
    throw new ApiError(502, `${service} returned invalid JSON.`);
  }
}

function sendJson(response, status, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

function readKubernetesFile(path, message) {
  try {
    return readFileSync(path);
  } catch {
    throw new ApiError(503, message);
  }
}

function requestKubernetesJson(path, env) {
  const host = env.KUBERNETES_API_HOST?.trim();
  const port = Number(env.KUBERNETES_API_PORT || 443);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ApiError(503, 'Kubernetes read-only access is not configured.');
  }

  const token = readKubernetesFile(
    env.KUBERNETES_TOKEN_FILE || '/var/run/secrets/kubernetes.io/serviceaccount/token',
    'Kubernetes service-account token is unavailable.',
  ).toString('utf8').trim();
  const ca = readKubernetesFile(
    env.KUBERNETES_CA_FILE || '/var/run/secrets/kubernetes.io/serviceaccount/ca.crt',
    'Kubernetes API CA certificate is unavailable.',
  );
  if (!token) throw new ApiError(503, 'Kubernetes service-account token is empty.');

  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    const request = httpsRequest({
      hostname: host,
      port,
      path,
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      ca,
      servername: host,
    }, (response) => {
      response.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > maxUpstreamBytes) {
          request.destroy(new ApiError(502, 'Kubernetes API response exceeded the size limit.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new ApiError(502, `Kubernetes API returned HTTP ${response.statusCode}.`));
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new ApiError(502, 'Kubernetes API returned invalid JSON.'));
        }
      });
    });
    request.setTimeout(5000, () => request.destroy(new ApiError(504, 'Kubernetes API request timed out.')));
    request.on('error', reject);
    request.end();
  });
}

function environmentStatus(deployment, namespace, applicationHealth) {
  const desired = deployment?.spec?.replicas ?? 1;
  const generation = deployment?.metadata?.generation;
  const observedGeneration = deployment?.status?.observedGeneration ?? 0;
  const ready = deployment?.status?.readyReplicas ?? 0;
  const updated = deployment?.status?.updatedReplicas ?? 0;
  const available = deployment?.status?.availableReplicas ?? 0;
  if (!Number.isInteger(desired) || desired < 1 || !Number.isInteger(generation) ||
      !Number.isInteger(observedGeneration) || !Number.isInteger(ready) ||
      !Number.isInteger(updated) || !Number.isInteger(available)) {
    throw new ApiError(502, 'Kubernetes returned an unexpected deployment status.');
  }

  const deadlineExceeded = (deployment.status?.conditions ?? []).some(
    (condition) => condition.type === 'Progressing' && condition.status === 'False' && condition.reason === 'ProgressDeadlineExceeded',
  );
  const current = observedGeneration >= generation && updated >= desired && available >= desired && ready >= desired;
  const status = applicationHealth !== 'healthy' || deadlineExceeded
    ? 'degraded'
    : current
      ? 'healthy'
      : 'progressing';

  return {
    environment: namespace.replace(/^releasedesk-/, ''),
    status,
    applicationHealth,
    desiredReplicas: desired,
    readyReplicas: ready,
    updatedReplicas: updated,
    availableReplicas: available,
    generation,
    observedGeneration,
    image: deployment.spec?.template?.spec?.containers?.find((container) => container.name === 'frontend')?.image ?? 'unknown',
  };
}

export function createApiServer(env = process.env, fetcher = fetch, kubernetesGetter = (path) => requestKubernetesJson(path, env)) {
  const cache = new Map();
  const inFlight = new Map();

  async function cachedJson(key, ttlMs, loader) {
    const existing = cache.get(key);
    if (existing && existing.expiresAt > Date.now()) {
      cache.delete(key);
      cache.set(key, existing);
      return { body: existing.body, hit: true };
    }
    cache.delete(key);

    const pending = inFlight.get(key);
    if (pending) return { body: await pending, hit: true };

    const load = Promise.resolve().then(loader);
    inFlight.set(key, load);
    try {
      const body = await load;
      cache.set(key, { body, expiresAt: Date.now() + ttlMs });
      if (cache.size > 100) cache.delete(cache.keys().next().value);
      return { body, hit: false };
    } finally {
      inFlight.delete(key);
    }
  }

  async function sendCachedJson(response, key, ttlMs, loader) {
    const result = await cachedJson(key, ttlMs, loader);
    sendJson(response, 200, result.body, { 'X-ReleaseDesk-Cache': result.hit ? 'HIT' : 'MISS' });
  }

  return createServer(async (request, response) => {
    if (request.method !== 'GET') {
      sendJson(response, 405, { error: 'Only GET requests are supported.' });
      return;
    }

    const url = new URL(request.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/api/health') {
        sendJson(response, 200, { status: 'ok' });
        return;
      }

      const repository = env.GITHUB_REPOSITORY?.trim();
      if (!validRepository(repository)) {
        throw new ApiError(503, 'Set GITHUB_REPOSITORY on the server as owner/repository.');
      }

      const githubRequest = async (path) => {
        const headers = {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': apiVersion,
        };
        if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
        const upstream = await fetcher(
          `https://api.github.com/repos/${repository}/${path}`,
          { headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) },
        );
        return readUpstream(upstream, 'GitHub API');
      };

      if (url.pathname === '/api/config') {
        sendJson(response, 200, {
          repository,
          githubAuthenticated: Boolean(env.GITHUB_TOKEN),
          jenkinsConfigured: Boolean(env.JENKINS_URL && env.JENKINS_JOB),
        });
        return;
      }
      if (url.pathname === '/api/runs') {
        await sendCachedJson(response, `github:${repository}:runs`, 15000, () => githubRequest('actions/workflows/ci-cd.yml/runs?per_page=20'));
        return;
      }
      if (url.pathname === '/api/pulls') {
        await sendCachedJson(response, `github:${repository}:pulls`, 15000, () => githubRequest('pulls?state=all&per_page=20'));
        return;
      }

      const jobsMatch = /^\/api\/runs\/(\d+)\/jobs$/.exec(url.pathname);
      if (jobsMatch) {
        await sendCachedJson(response, `github:${repository}:jobs:${jobsMatch[1]}`, 20000, () => githubRequest(`actions/runs/${jobsMatch[1]}/jobs?per_page=100`));
        return;
      }

      if (url.pathname === '/api/environment') {
        const namespace = env.KUBERNETES_NAMESPACE?.trim();
        if (!namespace || !/^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/.test(namespace)) {
          throw new ApiError(503, 'Kubernetes environment status is not configured.');
        }
        await sendCachedJson(response, `kubernetes:${namespace}`, 5000, async () => {
          const deploymentPath = `/apis/apps/v1/namespaces/${encodeURIComponent(namespace)}/deployments/releasedesk`;
          const deployment = await kubernetesGetter(deploymentPath);
          let applicationHealth = 'unhealthy';
          try {
            const health = await fetcher('http://127.0.0.1:8080/healthz', {
              redirect: 'error',
              signal: AbortSignal.timeout(3000),
            });
            if (health.ok && (await health.text()).trim() === 'ok') applicationHealth = 'healthy';
          } catch {
            applicationHealth = 'unhealthy';
          }
          return environmentStatus(deployment, namespace, applicationHealth);
        });
        return;
      }

      if (url.pathname === '/api/jenkins') {
        const jenkinsBase = configuredJenkinsUrl(env);
        const job = env.JENKINS_JOB?.trim();
        if (!job || job.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
          throw new ApiError(503, 'Set JENKINS_JOB on the server using Jenkins job path segments.');
        }
        if (Boolean(env.JENKINS_USER) !== Boolean(env.JENKINS_TOKEN)) {
          throw new ApiError(503, 'Configure both JENKINS_USER and JENKINS_TOKEN, or leave both unset.');
        }

        const jobPath = job.split('/').map((segment) => `job/${encodeURIComponent(segment)}`).join('/');
        const jenkinsUrl = new URL(`${jobPath}/api/json`, jenkinsBase.href.endsWith('/') ? jenkinsBase : `${jenkinsBase.href}/`);
        jenkinsUrl.searchParams.set('tree', 'name,url,color,builds[number,displayName,url,result,building,timestamp,duration]{0,10}');
        const headers = { Accept: 'application/json' };
        if (env.JENKINS_USER && env.JENKINS_TOKEN) {
          headers.Authorization = `Basic ${Buffer.from(`${env.JENKINS_USER}:${env.JENKINS_TOKEN}`).toString('base64')}`;
        }
        await sendCachedJson(response, `jenkins:${jenkinsUrl.href}`, 15000, async () => {
          const upstream = await fetcher(jenkinsUrl, {
            headers,
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
          });
          return readUpstream(upstream, 'Jenkins API');
        });
        return;
      }

      sendJson(response, 404, { error: 'Not found.' });
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 502;
      const message = error instanceof ApiError ? error.message : 'The configured integration is unavailable.';
      const headers = error instanceof ApiError && error.retryAfterSeconds
        ? { 'Retry-After': String(error.retryAfterSeconds) }
        : {};
      if (!response.headersSent) sendJson(response, status, { error: message }, headers);
      else response.destroy();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createApiServer();
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3001);
  server.listen(port, host, () => console.log(`ReleaseDesk read-only API listening on ${host}:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close((error) => {
      if (error) {
        console.error('Failed to stop ReleaseDesk API cleanly.');
        process.exitCode = 1;
      }
    }));
  }
}
