# ReleaseDesk

React + TypeScript sample frontend with an illustrated CI/CD operations guide.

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

## Check

```powershell
npm run lint
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:e2e
helm lint helm/releasedesk -f helm/releasedesk/values-production.yaml
docker build -t releasedesk:local .
```

## Delivery

- GitHub Actions: PR checks, main SonarQube gate, Trivy, GitHub Container Registry publishing, Cosign signing, SBOM, Kubernetes development/test deployment.
- Jenkins: verify successful Actions candidate, exact digest, image signature, fresh scan, release-manager approval, Kubernetes production deployment.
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

## Rebuild Documentation

```powershell
npm run test:e2e
node scripts/capture-guide.mjs
npm run docs
```

Screenshots are stored in docs/screenshots. Review the generated Word layout before publishing an organization-specific revision. No secrets belong in browser configuration, git, or screenshots.