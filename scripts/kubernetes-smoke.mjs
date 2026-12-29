import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

const namespace = process.env.K8S_TEST_NAMESPACE || 'releasedesk-validation';
const release = 'releasedesk-validation';
const chart = 'helm/releasedesk';
const frontendImage = 'local/releasedesk:local';
const apiImage = 'local/releasedesk-api:local';

function command(program, args, options = {}) {
  const result = spawnSync(program, args, {
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });
  if (result.error || result.status !== 0) {
    const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
    throw new Error(`${program} ${args.join(' ')} failed${output ? `: ${output}` : ''}`);
  }
  return result.stdout.trim();
}

function jsonCommand(program, args) {
  try {
    return JSON.parse(command(program, args));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`${program} returned invalid JSON.`, { cause: error });
    throw error;
  }
}

function canI(args) {
  const result = spawnSync('kubectl', ['auth', 'can-i', ...args], {
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 1024 * 1024,
  });
  if (result.error || ![0, 1].includes(result.status)) {
    throw new Error(`kubectl auth can-i ${args.join(' ')} failed: ${result.stderr?.trim() || result.error?.message || 'unknown error'}`);
  }
  return result.stdout.trim();
}

function verifyUnsafeSsoUrlsFailClosed() {
  const result = spawnSync('helm', [
    'template', release, chart,
    '--set', 'api.enabled=true',
    '--set-string', 'api.githubRepository=owner/releasedesk',
    '--set', 'ingress.enabled=true',
    '--set-string', 'ingress.tlsSecret=validation-tls',
    '--set', 'ingress.auth.enabled=true',
    '--set-string', 'ingress.auth.url=https://user:password@auth.example.test/oauth2/auth',
    '--set-string', 'ingress.auth.signInUrl=https://auth.example.test/oauth2/start',
  ], { encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 });
  if (result.status === 0 || !`${result.stdout}${result.stderr}`.includes('without userinfo or a fragment')) {
    throw new Error('Helm did not reject credential-bearing external SSO URLs.');
  }
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (!address || typeof address === 'string') throw new Error('Could not allocate a local port for Kubernetes smoke checks.');
  return address.port;
}

async function waitForEndpoint(url, child) {
  const deadline = Date.now() + 30000;
  let lastError;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('kubectl port-forward exited before the smoke endpoint was ready.');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(500);
  }
  throw new Error(`Kubernetes smoke endpoint did not become ready: ${lastError instanceof Error ? lastError.message : 'timeout'}`);
}

async function assertEndpoint(baseUrl, path, expectedStatus = 200) {
  const response = await fetch(new URL(path, baseUrl), {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (response.status !== expectedStatus) throw new Error(`${path} returned HTTP ${response.status}, expected ${expectedStatus}.`);
  return response;
}

function verifyRenderedResources() {
  const deployment = jsonCommand('kubectl', ['get', 'deployment', 'releasedesk', '-n', namespace, '-o', 'json']);
  const containers = deployment.spec?.template?.spec?.containers ?? [];
  const frontend = containers.find((container) => container.name === 'frontend');
  const api = containers.find((container) => container.name === 'api');
  if (!frontend || !api) throw new Error('The frontend and API containers must both be present.');
  if (api.env?.find((item) => item.name === 'HOST')?.value !== '0.0.0.0') {
    throw new Error('Kubernetes API health probes require a Pod-reachable API listener.');
  }
  if ((frontend.volumeMounts ?? []).some((mount) => mount.mountPath?.includes('/var/run/secrets/kubernetes.io/serviceaccount'))) {
    throw new Error('The frontend container must not receive the Kubernetes service-account token.');
  }
  if (!(api.volumeMounts ?? []).some((mount) => mount.mountPath === '/var/run/secrets/kubernetes.io/serviceaccount' && mount.readOnly)) {
    throw new Error('The API container must receive the read-only projected Kubernetes credentials.');
  }
  if (!(deployment.spec.template.spec.volumes ?? []).some((volume) =>
    volume.name === 'kube-api-access' && volume.projected?.sources?.some((source) => source.serviceAccountToken))) {
    throw new Error('The pod must use a projected short-lived Kubernetes service-account token.');
  }

  const service = jsonCommand('kubectl', ['get', 'service', 'releasedesk', '-n', namespace, '-o', 'json']);
  if ((service.spec?.ports ?? []).some((port) => port.port === 3001 || port.targetPort === 3001)) {
    throw new Error('The API port must not be exposed through the Kubernetes Service.');
  }

  const role = jsonCommand('kubectl', ['get', 'role', 'releasedesk-readonly', '-n', namespace, '-o', 'json']);
  const [rule] = role.rules ?? [];
  if ((role.rules ?? []).length !== 1 || rule.apiGroups?.join(',') !== 'apps' ||
      rule.resources?.join(',') !== 'deployments' || rule.resourceNames?.join(',') !== 'releasedesk' ||
      rule.verbs?.join(',') !== 'get') {
    throw new Error('The API role must be limited to get on the releasedesk Deployment.');
  }

  const policy = jsonCommand('kubectl', ['get', 'networkpolicy', 'releasedesk-ingress-only', '-n', namespace, '-o', 'json']);
  const allowedFrom = (policy.spec?.ingress ?? []).flatMap((ruleEntry) => ruleEntry.from ?? []);
  if (!allowedFrom.length || allowedFrom.some((source) => source.namespaceSelector?.matchLabels?.['kubernetes.io/metadata.name'] !== 'ingress-nginx' ||
      source.podSelector?.matchLabels?.['app.kubernetes.io/name'] !== 'ingress-nginx')) {
    throw new Error('Dashboard ingress must be limited to the configured ingress-controller pods.');
  }
  if ((policy.spec?.ingress ?? []).flatMap((entry) => entry.ports ?? []).some((port) => port.port === 3001)) {
    throw new Error('The API port must not be exposed through the NetworkPolicy.');
  }

  const ingress = jsonCommand('kubectl', ['get', 'ingress', 'releasedesk', '-n', namespace, '-o', 'json']);
  const annotations = ingress.metadata?.annotations ?? {};
  if (!ingress.spec?.tls?.length ||
      annotations['nginx.ingress.kubernetes.io/auth-url'] !== 'https://auth.example.test/oauth2/auth' ||
      annotations['nginx.ingress.kubernetes.io/auth-signin'] !== 'https://auth.example.test/oauth2/start') {
    throw new Error('The ingress must require TLS and external SSO authentication on its dashboard route.');
  }

  const monitoringRender = command('helm', [
    'template', release, chart, '--namespace', namespace,
    '--set', 'api.enabled=true',
    '--set-string', 'api.githubRepository=owner/releasedesk',
    '--set', 'ingress.enabled=true',
    '--set-string', 'ingress.tlsSecret=validation-tls',
    '--set', 'ingress.auth.enabled=true',
    '--set-string', 'ingress.auth.url=https://auth.example.test/oauth2/auth',
    '--set-string', 'ingress.auth.signInUrl=https://auth.example.test/oauth2/start',
    '--set', 'monitoring.enabled=true',
  ]);
  if (!monitoringRender.includes('kubernetes.io/metadata.name: "monitoring"') ||
      !monitoringRender.includes('app.kubernetes.io/name: prometheus') ||
      !monitoringRender.includes('alert: ReleaseDeskReplicaAvailabilityBelowTarget')) {
    throw new Error('Monitoring render is missing the configured Prometheus access selector or availability alert.');
  }

  const account = `system:serviceaccount:${namespace}:releasedesk-readonly`;
  const canReadDeployment = canI(['get', 'deployments.apps/releasedesk', '-n', namespace, '--as', account]);
  const canReadSecrets = canI(['get', 'secrets', '-n', namespace, '--as', account]);
  const canDeleteDeployment = canI(['delete', 'deployments.apps/releasedesk', '-n', namespace, '--as', account]);
  if (canReadDeployment !== 'yes' || canReadSecrets !== 'no' || canDeleteDeployment !== 'no') {
    throw new Error('The API service account permissions do not match the expected least-privilege contract.');
  }
}

async function verifyLiveApi() {
  const port = await freePort();
  const child = spawn('kubectl', [
    'port-forward', '--address', '127.0.0.1', '-n', namespace, 'service/releasedesk', `${port}:80`,
  ], { stdio: 'ignore' });
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForEndpoint(`${baseUrl}/healthz`, child);
    const health = await assertEndpoint(baseUrl, '/healthz');
    if ((await health.text()).trim() !== 'ok') throw new Error('Frontend health endpoint returned an unexpected body.');

    const config = await assertEndpoint(baseUrl, '/api/config');
    const configBody = await config.json();
    if (configBody.repository !== 'owner/releasedesk' || configBody.githubAuthenticated !== false) {
      throw new Error('The API configuration endpoint returned unexpected repository or credential state.');
    }

    const environment = await assertEndpoint(baseUrl, '/api/environment');
    const body = await environment.json();
    if (body.environment !== namespace.replace(/^releasedesk-/, '') ||
        body.status !== 'healthy' || body.applicationHealth !== 'healthy' ||
        body.readyReplicas < 1 || body.image !== frontendImage) {
      throw new Error(`Live Kubernetes status contract failed: ${JSON.stringify(body)}`);
    }
  } finally {
    child.kill();
    await new Promise((resolve) => {
      if (child.exitCode !== null) resolve();
      else {
        child.once('exit', resolve);
        setTimeout(resolve, 2000).unref();
      }
    });
  }
}

async function main() {
  if (!/^releasedesk-validation(?:-[a-z0-9-]+)?$/.test(namespace)) {
    throw new Error('K8S_TEST_NAMESPACE must start with releasedesk-validation.');
  }
  const existing = spawnSync('kubectl', ['get', 'namespace', namespace, '-o', 'name'], { encoding: 'utf8' });
  if (existing.status === 0) throw new Error(`Refusing to modify existing namespace ${namespace}.`);
  if (!['NotFound', 'not found'].some((text) => existing.stderr?.includes(text))) {
    throw new Error(`Could not confirm validation namespace is unused: ${existing.stderr?.trim() || 'kubectl failed'}`);
  }

  command('docker', ['image', 'inspect', frontendImage]);
  command('docker', ['image', 'inspect', apiImage]);
  verifyUnsafeSsoUrlsFailClosed();
  command('kubectl', ['create', 'namespace', namespace]);
  let installed = false;
  try {
    command('helm', [
      'upgrade', '--install', release, chart,
      '--namespace', namespace,
      '--set', 'api.enabled=true',
      '--set-string', 'api.githubRepository=owner/releasedesk',
      '--set-string', 'image.repository=local/releasedesk',
      '--set-string', 'image.tag=local',
      '--set-string', 'api.image.repository=local/releasedesk-api',
      '--set-string', 'ingress.tlsSecret=validation-tls',
      '--set', 'ingress.enabled=true',
      '--set', 'ingress.auth.enabled=true',
      '--set-string', 'ingress.auth.url=https://auth.example.test/oauth2/auth',
      '--set-string', 'ingress.auth.signInUrl=https://auth.example.test/oauth2/start',
      '--atomic', '--wait', '--timeout', '180s',
    ]);
    installed = true;
    verifyRenderedResources();
    await verifyLiveApi();
    console.log('Kubernetes smoke checks passed: rollout, health, API/RBAC, token isolation, TLS/SSO ingress, and NetworkPolicy selectors.');
  } finally {
    try {
      if (installed) {
        command('helm', ['uninstall', release, '--namespace', namespace]);
      }
    } finally {
      command('kubectl', ['delete', 'namespace', namespace, '--wait=true', '--timeout=120s']);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Kubernetes smoke checks failed.');
  process.exitCode = 1;
});
