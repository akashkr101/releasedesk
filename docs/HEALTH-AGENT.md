# Hourly Health Agent

## What Was Created

Two complementary agents are included:

- **Unattended checker:** .github/workflows/health-agent.yml runs scripts/health-agent.mjs hourly at minute 17, UTC, or manually through Actions. It writes Markdown/JSON reports and manages a GitHub incident issue.
- **Interactive investigator:** select **ReleaseDesk Operations** in the VS Code Copilot agent picker. Provide the report to get a read-only diagnosis and safe next steps. It cannot run on a timer or monitor after the chat ends.

**Neither is active remotely yet.** The repository must be pushed to GitHub, services configured, and the workflow enabled and tested. No notification was sent while implementing this feature. Mocked tests are not proof of live connectivity or delivery.

## Scope and Limits

Each run checks lint, scoped unit coverage, Jenkinsfile-linter helper tests, frontend build, Chromium desktop/mobile tests, npm HIGH/CRITICAL audit, the latest completed main delivery workflow, three app health endpoints, the latest completed Jenkins production build, SonarQube gate, GitHub Container Registry repository reachability, Prometheus scrape targets, Grafana database health, and three Kubernetes Deployments.

PASS means only that check's contract passed. Missing endpoint configuration is UNCONFIGURED and blocks an overall green result. HTTP probes time out after 15 seconds and do not follow redirects or accept URL credentials. Query strings are rejected except SonarQube's single non-secret projectKey parameter. Each local gate has a four-minute limit; audit has two minutes. Service credentials are stripped from child-process environments. Individual command output is not copied into incident issues; reproduce the named command locally for detailed errors.

This does NOT check every resource, browser error, backup, DNS/TLS expiry, log anomaly, certificate renewal, image signature, current container CVE, Alertmanager receiver, or business transaction. Trivy/Cosign remain delivery gates in the existing pipelines; this hourly agent does not rerun them. Repository reachability does not prove a specific digest exists. Kubernetes checks available/updated replicas and observed generation, not all cluster components. Jenkins must have a completed SUCCESS build; an in-progress job does not hide a prior failed completed build. GitHub checks the latest completed non-PR main run in the most recent 30 runs, so a running/waiting newer release is not treated as completed or healthy evidence for that new release. No freshness/overdue-release policy is enforced.

The chart's Prometheus alerts detect missing/down exporter and deployment metrics, NGINX health, incomplete rollouts, unavailable replicas, and replica availability below a 99% target for five minutes. This target measures replica availability only; it is not end-user availability. NGINX `stub_status` does not expose HTTP response-code breakdown or request latency, so this is not an HTTP error-rate/latency SLO. Add ingress-controller metrics or an approved synthetic-probe exporter before defining and paging on those SLOs. Configure and test Alertmanager receivers separately; rendering a PrometheusRule does not prove that pages or notifications are delivered.

GitHub schedules are best-effort, may be delayed/dropped, and run only from the default branch. This workflow requires that branch to be main. Public repositories with prolonged inactivity can have schedules disabled. GitHub downtime, runner starvation, cancellation, timeout, checkout failure, or reporting failure can prevent notifications. Use an independent dead-man's-switch/external monitoring service for missing-run detection and Prometheus/Alertmanager for near-real-time paging. This is hourly supervision, not continuous real-time monitoring or guaranteed email delivery.

## Activate Step by Step

1. Follow docs/SOP.md to deploy the underlying toolchain. Do not expose private Kubernetes APIs, Jenkins, SonarQube, or Grafana publicly for this monitor.
2. Push this code to your GitHub repository's default main branch. Enable Actions, repository Issues, and permissions allowing this workflow's contents:read, actions:read, issues:write. It uses the automatic GITHUB_TOKEN; no personal access token is required for same-repository reporting.
3. Configure the repository variables below at **Settings > Secrets and variables > Actions > Variables**. These must be exact endpoint URLs, not just homepages. Do not enter credentials/query secrets in URLs. Use approved HTTPS with a trusted CA. Kubernetes REST URLs must match your cluster and namespace.

| Variable | Endpoint example / expected response |
| --- | --- |
| HEALTH_DEV_URL | https://dev.example.com/healthz; HTTP 200, body ok |
| HEALTH_TEST_URL | https://test.example.com/healthz; HTTP 200, body ok |
| HEALTH_PROD_URL | https://app.example.com/healthz; HTTP 200, body ok |
| HEALTH_JENKINS_URL | https://jenkins.example.com/job/ReleaseDesk-production/api/json; lastCompletedBuild.result must be SUCCESS |
| HEALTH_SONAR_URL | https://sonar.example.com/api/qualitygates/project_status?projectKey=releasedesk; projectStatus.status must be OK |
| HEALTH_REGISTRY_URL | https://ghcr.io/v2/akashkr101/releasedesk/manifests/latest; HTTP 200/401 according to the configured read identity |
| HEALTH_PROMETHEUS_URL | https://prometheus.example.com/api/v1/targets; successful JSON with UP service=releasedesk targets in all three namespaces |
| HEALTH_GRAFANA_URL | https://grafana.example.com/api/health; database=ok |
| HEALTH_K8S_DEV_URL | https://DEV_CLUSTER/apis/apps/v1/namespaces/releasedesk-development/deployments/releasedesk |
| HEALTH_K8S_TEST_URL | https://TEST_CLUSTER/apis/apps/v1/namespaces/releasedesk-test/deployments/releasedesk |
| HEALTH_K8S_PROD_URL | https://PROD_CLUSTER/apis/apps/v1/namespaces/releasedesk-production/deployments/releasedesk |

**SonarQube note:** use the project key from sonar-project.properties. Only projectKey is allowed in the query, with no token/password parameter. Supply authentication separately through HEALTH_SONAR_AUTH.

4. Add optional authentication values directly in GitHub **Secrets**, never chat or source. Names: HEALTH_JENKINS_AUTH, HEALTH_SONAR_AUTH, HEALTH_REGISTRY_AUTH, HEALTH_PROMETHEUS_AUTH, HEALTH_GRAFANA_AUTH, HEALTH_K8S_DEV_AUTH, HEALTH_K8S_TEST_AUTH, HEALTH_K8S_PROD_AUTH. Each is the complete Authorization header value, such as Bearer TOKEN or Basic BASE64_USER_COLON_TOKEN. Base64 is not encryption. Use distinct short-lived read-only identities; rotate/renew them. Unauthenticated services may omit their header secret. Authentication failures are FAIL, not skipped.
5. Kubernetes identities need only get on deployments.apps named releasedesk in the applicable namespace; obtain minimal Role/RoleBinding and tokens from your administrator. Do NOT reuse production-kubeconfig or the deployment ClusterRole: the existing deployer role can write resources. This monitor never deploys to production. If private CA/network access is required, use a protected isolated Linux self-hosted runner with approved trust configuration and change runs-on accordingly. Never turn off TLS certificate validation. Do not run untrusted PRs on that runner. Node fetch uses these HTTPS endpoints; kubeconfig exec plugins are not used.
6. This Prometheus check expects all three namespaces in one response. If production is in a separate cluster, use an approved central/federated monitoring view that includes all three targets, or extend the checker and tests to query each Prometheus independently. Do not pretend a dev-only Prometheus proves production health.
7. Jenkins credentials need Overall/Read and Job/Read on the selected job; no Build/Configure/Replay rights. Sonar credentials need read/browse access to the project. GitHub Container Registry credentials need package read only. Grafana/Prometheus credentials, when required by your proxy, must allow only the relevant read APIs. Organization access controls and APIs may differ; verify each response contract.
8. Go to **Actions > ReleaseDesk hourly health agent > Run workflow > main**. Inspect the summary, Markdown/JSON artifact, and incident issue. Complete setup before expecting green results; initial UNCONFIGURED incidents are intentional. The workflow never commits reports or modifies delivery jobs.
9. In GitHub **Settings > Notifications**, enable your desired verified email notifications for Actions and issue participation. Under the repository's **Watch > Custom**, enable **Issues**, or explicitly subscribe to the incident issue. The bot-created issue does not automatically email every repository owner. Test receipt in YOUR mailbox. Reports may contain operational status; use a private repository if necessary.

## Reporting Behavior

- Every completed checker run writes health-reports/latest.md and latest.json, adds a run summary, and uploads reports with 14-day retention.
- Any FAIL or UNCONFIGURED result creates one bot-owned incident issue. Further runs update its body; a change in check states adds a comment, avoiding unchanged hourly comment spam. New issues, state-change comments, and recovery comments generate GitHub notifications according to subscriptions. Unchanged failures do not force repeated emails.
- Once every required check is PASS, the agent comments with recovery and closes the incident. A later regression creates a new incident. Do not delete the hidden marker from a bot issue; it is the deduplication key.
- Notification API failures cause workflow failure; the report remains local to the job/artifact if upload succeeds. Preparation failures after checkout attempt a minimal fallback report/issue. Full runner outages require independent alerting.
- No remediation, credential rotation, deployment, rollback, or infrastructure restart is performed.

## Verify Before Relying On It

1. Run npm run health:test. These isolated tests cover passing/failing/unconfigured responses, secret safety, notification errors, and issue create/update/recovery without real requests.
2. Configure all endpoints and run the workflow manually. Verify that every contract passes, not merely that the job started.
3. In a controlled test, temporarily set HEALTH_TEST_URL to a known invalid test path. Run manually and confirm FAIL, the incident issue, artifact, and your email notification. Do not stop a real production service for this drill.
4. Run unchanged again and confirm no duplicate issue. Restore the URL, run again, and confirm the recovery comment and closure. Test expired credentials and failure to deliver reports as well.
5. Confirm an actual hourly run appears after activation; record its URL and notification evidence. No live schedule or notification is validated until these steps are complete.

## Run Locally

```powershell
npm ci
npx playwright install chromium
npm run health:test
npm run health:check
```

Set endpoint environment variables securely if live probes are intended. Without them the checker intentionally exits nonzero and writes UNCONFIGURED entries. Local issue reporting defaults OFF. To enable it explicitly, set HEALTH_REPORT_ISSUE=true, GITHUB_REPOSITORY=owner/repo, and GH_TOKEN through your secure secret mechanism; use minimum Actions-read/Issues-write permissions. Never paste tokens into chat. Local runs do not schedule anything.

The Copilot **ReleaseDesk Operations** agent can read an exported report and recommend safe diagnostics, but cannot independently run these commands or contact private services because it has read/search tools only. Use your normal reviewed coding workflow for any fix.

## Implementation Validation

The checker has 12 passing isolated tests. Project ESLint and actionlint passed for the new workflow. A real local checker invocation generated the Markdown/JSON report: lint, build, browser tests, and severe npm audit passed; service/delivery probes were UNCONFIGURED. Coverage was correctly marked FAIL because Vitest exited with EBUSY while removing coverage/.tmp on Windows, even though its four assertions passed. A standalone rerun passed, and a CI-mode reproduction confirmed the file-lock error. This is not a successful live monitoring run or notification test. Avoid concurrent coverage runs and investigate local file locking rather than suppressing nonzero exits. The scheduled job defaults to Linux; its first hosted run remains unverified.