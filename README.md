# ReleaseDesk

React + TypeScript sample frontend with an illustrated CI/CD operations guide.

![ReleaseDesk delivery overview showing sample data](docs/screenshots/app-desktop.png)

*The dashboard with its built-in sample data.*

## Architecture

![ReleaseDesk delivery architecture reference diagram](docs/screenshots/guide-architecture.png)

## Start

Requires Node.js 22.23.4+ (compatible Node 22 LTS) and npm.

```powershell
npm ci
npm run dev -- --port 5173 --strictPort
```

Open http://localhost:5173. By default, the app displays sample data. To show live read-only workflow runs for a **public** GitHub repository, set `VITE_GITHUB_REPOSITORY=owner/repository` in a local `.env.local` file and restart Vite:

```powershell
Copy-Item .env.example .env.local
# Edit .env.local and set VITE_GITHUB_REPOSITORY=owner/repository
npm run dev -- --port 5173 --strictPort
```

The browser calls GitHub's unauthenticated public API; private repositories, Jenkins, Kubernetes, deployments, and health endpoints are not connected. Never put credentials or tokens in `VITE_*` variables. If API access fails or is rate-limited, the dashboard shows the error rather than substituting sample runs.

### Optional server-side integrations

For a private GitHub repository or Jenkins, use the read-only local API instead of putting credentials in the browser. Create an untracked `.env.local`, set `VITE_GITHUB_REPOSITORY=owner/repository`, `VITE_GITHUB_API_MODE=server`, and server-only `GITHUB_REPOSITORY`, `GITHUB_TOKEN`, `JENKINS_URL`, `JENKINS_JOB`, `JENKINS_USER`, and `JENKINS_TOKEN` as needed. The GitHub token should have only Actions:read and Pull requests:read; the Jenkins account should have only the required read permissions. Leave the Jenkins values blank if you do not use Jenkins.

Run the API and Vite in separate terminals:

```powershell
npm run api:dev
npm run dev -- --port 5173 --strictPort
```

The local API binds to loopback and Vite proxies `/api` to it. In Kubernetes, server mode can display the live Deployment rollout, ready replicas, and the frontend `/healthz` probe using a namespace-scoped, read-only service account. The optional API sidecar is disabled by default. Enabling it requires a TLS ingress and ingress-nginx external-auth annotations; point those at your organization-managed OAuth2/OIDC auth proxy, protect all dashboard paths, and store tokens in Kubernetes Secrets or an approved external secret manager. See [the deployment input guide](docs/DEPLOYMENT-INPUTS.md) and [the SOP](docs/SOP.md).

## Check

```powershell
npm run lint
npm run api:test
npm run promotion:test
npm run smoke:test
npm run jenkins:test
npm run test:coverage
npm run sonar:test
npm run build
npx playwright install chromium
npm run test:e2e
helm lint helm/releasedesk -f helm/releasedesk/values-production.yaml
docker build -t releasedesk:local .
```

Before a main-branch SonarQube scan, configure `SONAR_HOST_URL` as a repository variable and `SONAR_TOKEN` as a repository secret. The workflow validates both values and fails with a specific setup message if either is missing; it never prints the token.

## Delivery

- GitHub Actions: PR checks, SonarQube gate, Trivy, GitHub Container Registry publishing, Cosign signing, SBOM, Kubernetes development/test deployment.
- Jenkins: verify the successful Actions candidate, both immutable image digests/signatures, fresh scans, release-manager approval, and Kubernetes production deployment.
- Read-only integration API: optional GitHub workflow/job/pull-request data and Jenkins build history; disabled by default and requires separately enforced organization SSO before private credentials are configured.
- Delivery smoke checks: optional authenticated HTTPS probes of the deployed ingress after in-cluster rollout checks.
- Helm: non-root NGINX, probes/resources, production HPA/PDB, optional TLS ingress and Prometheus integration.
- Monitoring: Prometheus/Alertmanager Helm values, NGINX exporter, ServiceMonitor/alerts, provisionable Grafana dashboard.
- Dependabot: weekly dependency, action, and container updates.

**Begin with [the Word SOP](docs/ReleaseDesk-CI-CD-SOP.docx)** or [its Markdown source](docs/SOP.md). The guide explains every credential, environment, prerequisite, setup step, release check, rollback, and limitation. [Annotated setup illustrations](docs/illustrated-guide.html) are labeled and are not real cloud execution evidence.

Remote services/accounts are not provisioned. Replace placeholders, bootstrap infrastructure/RBAC, configure credentials and policies, and review version pins before remote runs. GitHub-hosted runners orchestrate dev/test deployment; Kubernetes hosts the actual environments. Private clusters require approved private runner networking. Production credentials belong only in Jenkins.

## Hourly Health Agent

The [health-agent setup guide](docs/HEALTH-AGENT.md) explains the hourly GitHub Actions checker, endpoint variables, read-only credentials, incident issues, and email notification settings. It is not active until this project is pushed to GitHub and configured. Select **ReleaseDesk Operations** in Copilot for interactive read-only investigation of reports.

```powershell
npm run health:test
npm run health:check
```

Missing live configuration is reported as UNCONFIGURED, not success. No production changes are performed. GitHub schedules/notifications are best-effort, not guaranteed real-time paging.

## Deployment Readiness

Use [the deployment-inputs guide](docs/DEPLOYMENT-INPUTS.md) to configure GitHub, Jenkins, SonarQube, the registry, Kubernetes, ingress, TLS, and monitoring. The readiness command validates the non-secret input checklist without printing credentials.

```powershell
npm run setup:test
npm run setup:check
```

## Kubernetes and Jenkins Validation

The CI workflow runs the API-enabled Helm chart in a disposable kind cluster. To run the same checks locally, build/tag both images as `local/releasedesk:local` and `local/releasedesk-api:local`, ensure `kubectl` points to a disposable cluster, then run:

```powershell
docker build -t local/releasedesk:local .
docker build -t local/releasedesk-api:local -f Dockerfile.api .
npm run kubernetes:smoke
```

The smoke script creates and deletes only the `releasedesk-validation` namespace and refuses to run if that namespace already exists. It verifies rollout/health, API access, least-privilege RBAC, API-only token mounting, TLS/SSO ingress annotations, and NetworkPolicy selectors. The API listens on the Pod IP so kubelet HTTP probes work; port 3001 is not exposed by the Service or allowed through the pod NetworkPolicy. The auth URLs are test placeholders: this check verifies required policy wiring, not a live identity-provider login or NetworkPolicy enforcement by a production CNI.

The server-mode dashboard lists the latest Jenkins production builds with direct links and outcomes. Prometheus rules alert on missing/down exporter or Kubernetes metrics, NGINX health, rollout progress, replica availability, and a 99% replica-availability target; this is not a user-facing availability SLO. Configure and verify Alertmanager routing separately.

To validate the Declarative Jenkinsfile against a configured Jenkins controller, set `JENKINS_URL` and, when required, `JENKINS_USER` plus `JENKINS_TOKEN`, then run `npm run jenkins:lint`. Use a read-only identity permitted to access the controller's Pipeline linter endpoint. The token is sent only to the configured HTTPS controller and is never printed.

## Rebuild Documentation

```powershell
npm run test:e2e
node scripts/capture-guide.mjs
npm run docs
```

Screenshots are stored in docs/screenshots. Review the generated Word layout before publishing an organization-specific revision. No secrets belong in browser configuration, git, or screenshots.