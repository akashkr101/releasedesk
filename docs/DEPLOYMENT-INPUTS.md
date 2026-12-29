# ReleaseDesk Deployment Inputs

Run the readiness report before remote setup:

```powershell
npm run setup:test
npm run setup:check
```

The command reports missing values without reading or printing secret material. Reports are written under `health-reports/`, which is ignored by Git. Set checklist values in the terminal environment before running it, using `.env.example` as a reference. GitHub, Jenkins, and Kubernetes remain the systems of record for secrets.

## GitHub variables

| Location | Name | Required value |
| --- | --- | --- |
| Workflow constant | `ghcr.io/akashkr101/releasedesk` | GitHub Container Registry image repository |
| Repository variables | `SONAR_HOST_URL` | HTTPS SonarQube URL reachable by Actions |
| Repository variables | `VITE_GITHUB_REPOSITORY` | Optional `owner/repository` compiled into the dashboard |
| Repository variables | `VITE_GITHUB_API_MODE` | Optional `server` to use the server-side integration API; Pages always uses public mode |
| Development environment variable | `DEV_EXTERNAL_SMOKE_URL` | Optional external HTTPS base URL for post-deploy health/UI checks |
| Test environment variable | `TEST_EXTERNAL_SMOKE_URL` | Optional external HTTPS base URL for post-deploy health/UI checks |
| Repository variables | `SONAR_RUNNER_LABEL` | Optional private runner label for SonarQube; blank uses `ubuntu-latest` |
| Repository variables | `DELIVERY_RUNNER_LABEL` | Optional protected runner label for publishing |
| Repository variables | `DEVTEST_RUNNER_LABEL` | Optional runner label with Kubernetes network access |
| Repository variables | `HEALTH_RUNNER_LABEL` | Optional private runner label for health endpoints |

If an optional runner label is supplied, use a label available to the repository. Keep SonarQube scanning on a protected main-only runner and do not run untrusted pull-request code on privileged self-hosted agents.

## GitHub secrets

| Location | Name | Purpose |
| --- | --- | --- |
| Repository secret | `SONAR_TOKEN` | SonarQube scan token |
| Development environment | `KUBE_CONFIG_B64` | Development deployment kubeconfig |
| Test environment | `KUBE_CONFIG_B64` | Test deployment kubeconfig |
| Development/Test environment | `DEPLOYMENT_SMOKE_BEARER_TOKEN` | Optional read-only ingress probe token, used only when its external smoke URL is configured |

The health-agent authentication secrets are documented in `HEALTH-AGENT.md`.

## Optional GitHub and Jenkins dashboard integration

The private integration API is disabled by default. For local use, set `VITE_GITHUB_API_MODE=server` and `VITE_GITHUB_REPOSITORY=owner/repository` in `.env.local`, then configure `GITHUB_REPOSITORY` and any needed server-only credentials in that same untracked file. Start `npm run api:dev` and `npm run dev` in separate terminals. The local API binds to `127.0.0.1`.

For a Kubernetes deployment, set repository variables `VITE_GITHUB_API_MODE=server` and `VITE_GITHUB_REPOSITORY=owner/repository` before building the frontend. The Pages workflow deliberately overrides the mode to `public`; static Pages deployments cannot host the private API. For each environment that uses the API, set these Helm values:

```yaml
api:
  enabled: true
  githubRepository: owner/private-repository
  jenkinsUrl: https://jenkins.example.com
  jenkinsJob: ReleaseDesk/production
  existingSecret: releasedesk-integrations
ingress:
  enabled: true
  tlsSecret: releasedesk-tls
  controllerNamespace: ingress-nginx
  controllerPodSelector:
    app.kubernetes.io/name: ingress-nginx
  auth:
    enabled: true
    url: https://oauth2-proxy.example.com/oauth2/auth
    signInUrl: https://oauth2-proxy.example.com/oauth2/start?rd=$escaped_request_uri
```

The chart adds ingress-nginx external-auth annotations to the **whole dashboard ingress**, creates a NetworkPolicy allowing dashboard traffic only from the configured ingress controller, creates a dedicated service account and a namespace-scoped Role that can only `get` the `releasedesk` Deployment, and mounts its short-lived token/CA into the API container only. Set the ingress controller namespace and pod labels to match your cluster. Helm rejects non-HTTPS SSO URLs, embedded URL credentials, and URL fragments. The API binds the Pod IP for kubelet probes, but port 3001 is not exposed by the Service or allowed through the pod NetworkPolicy; validate the CNI's node-probe behavior. If monitoring is enabled, also set `monitoring.namespace` and `monitoring.podSelector` to the Prometheus pods that scrape this app; metrics access is restricted to that selector. The cluster CNI must enforce NetworkPolicy. Kubernetes Deployment status and the frontend `/healthz` probe feed the live environment panel. GitHub Pages deliberately stays in public mode. The API image digest is scanned, signed, and promoted alongside the frontend image.

Provision and test the OAuth2/OIDC proxy and its provider registration separately; the chart connects to an existing auth service and does not create identity-provider credentials. Do not expose the ClusterIP Service through an alternate path. Use an approved secret manager for the keys `github-token`, `jenkins-user`, and `jenkins-token`; never put credentials in GitHub variables, Helm values, VITE variables, source, or command history. Use a GitHub token with only Actions:read and Pull requests:read and a Jenkins identity with only Overall/Job read permissions. Private Jenkins or GitHub URLs must be HTTPS and reachable from the deployment pod.

## External deployment smoke checks

The deployment script always tests the Kubernetes service through port-forwarding. Optionally set environment variables `DEV_EXTERNAL_SMOKE_URL` and `TEST_EXTERNAL_SMOKE_URL` and the corresponding environment secret `DEPLOYMENT_SMOKE_BEARER_TOKEN` to check each deployed HTTPS ingress health endpoint and frontend document as well. Set `PROD_EXTERNAL_SMOKE_URL` in the Jenkins controller environment; when set, Jenkins binds the `production-smoke-token` Secret Text credential. The probe rejects non-HTTPS URLs and redirects, checks `/healthz` and `/`, and rolls back on failure. Leave the URL unset if ingress is not reachable from that runner; do not report the external check as passed unless it ran.

## Jenkins parameters and credentials

The repository includes `npm run jenkins:lint`, which submits the Declarative Jenkinsfile to the controller's Pipeline Model Converter endpoint. Set `JENKINS_URL` and, if authentication is required, both `JENKINS_USER` and `JENKINS_TOKEN`; the linter fetches and sends the controller's CSRF crumb when available. Use HTTPS and a least-privilege controller identity. This linter must run from a trusted environment with access to that Jenkins controller; do not expose Jenkins credentials to pull-request jobs.

The server-mode dashboard displays the latest ten Jenkins production builds, including results, timestamps, and links to the build pages. Prometheus rules cover missing/down exporter and deployment metrics, NGINX health, incomplete rollouts, unavailable replicas, and replica availability below a 99% target for five minutes. Replica availability is not end-user availability; `stub_status` cannot provide request failure rates or latency. Confirm rule selection and Alertmanager delivery through your own monitoring environment.

Create a pipeline from the repository's main branch. Enter per-release values in **Build with Parameters**:

| Input | Example | Rule |
| --- | --- | --- |
| `GH_REPO` | `owner/releasedesk` | One owner/repository pair |
| `IMAGE_REPOSITORY` | `ghcr.io/owner/releasedesk` | GitHub Container Registry repository |
| `GH_RUN_ID` | Successful Actions run ID | Successful main delivery only |
| `IMAGE_DIGEST` | `sha256:<64 hex>` | Exact tested immutable digest |
| `API_IMAGE_REPOSITORY` | `ghcr.io/owner/releasedesk-api` | Read-only integrations API image repository |
| `API_IMAGE_DIGEST` | `sha256:<64 hex>` | Exact tested API image digest from the same successful run |

Create credential IDs `github-read-actions`, `github-registry-read`, and `production-kubeconfig`. If production ingress smoke checks are enabled, also create `production-smoke-token` as a Secret Text credential. The `github-registry-read` credential is a GitHub Container Registry username/read token. Configure the agent label `releasedesk-prod`, set `PROD_EXTERNAL_SMOKE_URL` in the trusted Jenkins controller/job environment, and restrict the approval submitter from the placeholder `release-managers` before enabling the production job. Obtain both image repositories and digests from the successful run's production-candidate artifact/summary; Jenkins verifies and promotes both immutable artifacts together.

The archived `verified-promotion.json` records the Jenkins approver, approval time, and build URL together with the immutable image digest.

## Environment values

Set real DNS names and, for production, enable ingress and TLS after DNS/certificates exist:

- `helm/releasedesk/values-development.yaml`
- `helm/releasedesk/values-test.yaml`
- `helm/releasedesk/values-production.yaml`

Keep image repository and digest deployment-time overrides supplied by the pipeline.

## Not automated safely from this repository

These require an administrator or policy owner:

1. GitHub repository, branch rules, environments, runner registration, and secrets.
2. GitHub Container Registry package access and a read token for Jenkins.
3. SonarQube project, quality gate, project token, network allow-listing, and TLS.
4. Jenkins agent provisioning, credentials, job creation, approval identities, and controller permissions.
5. Kubernetes clusters, RBAC bindings, ingress, storage, DNS, certificates, registry pull credentials, metrics, and external health connectivity.
6. Prometheus/Alertmanager/Grafana installation and real notification receivers.
7. Security review, retention policies, backup/restore ownership, incident escalation, and disaster-recovery exercises.
