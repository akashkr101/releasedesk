# ReleaseDesk Frontend CI/CD Standard Operating Procedure

## 1. Purpose, Scope, and Honest Status

Document ID: RD-OPS-001. Version: 1.2. Updated: 17 November 2026. Owner: your platform engineering team. Approver: your release manager. Review after tool upgrades or every quarter.

Purpose: help a beginner run a sample frontend locally, configure its CI/CD toolchain, release it to development and test through GitHub Actions, and promote the same tested container to production through Jenkins.

This is a reference project, not a connected production platform. The frontend displays sample data by default and can optionally read public GitHub data or data through a separately configured server-side API. GitHub Actions and Jenkins execute pipelines; Kubernetes hosts the long-running environments. GitHub-hosted runners are temporary virtual machines, not persistent dev/test application hosting.

The project includes runnable frontend code, unit and browser tests, a Dockerfile, an optional read-only integration API and API sidecar, GitHub Actions workflow, Jenkinsfile, Helm chart, RBAC bootstrap example, SonarQube configuration, monitoring values, a Grafana dashboard, a local SonarQube/Jenkins lab, and this illustrated SOP.

Real app screenshots were captured locally with Playwright. The tool setup images are screenshots of the project's annotated guide, not of your accounts or of successful remote builds. Every such image is labeled. Real GitHub, GitHub Container Registry, SonarQube, Jenkins, and Grafana account screenshots must be added to your change record after setup, with secrets redacted.

Not provisioned automatically: GitHub Container Registry package access, SonarQube project/token, Jenkins controller/agent, Kubernetes cluster, DNS, TLS certificates, cloud IAM, or paid services. Never enter secrets into chat, source control, screenshots, or command history.

## 2. Architecture and Tool Responsibilities

![Figure 1. Reference architecture: GitHub Actions dev/test delivery, Jenkins production, Kubernetes hosting, and monitoring.](screenshots/guide-architecture.png)

| Tool | Responsibility | Configuration location |
| --- | --- | --- |
| Git / GitHub | Source control, pull requests, branch protection, review | GitHub repository settings |
| GitHub Actions | CI; container publishing; development and test CD | .github/workflows/ci-cd.yml |
| React / TypeScript / Vite | Sample frontend and production static build | src/; package.json; vite.config.ts |
| Node.js read-only API | Optional GitHub workflow/PR/job and Jenkins build reads | api/server.mjs; Dockerfile.api |
| ESLint / Vitest / Playwright | Lint; release-filter unit coverage; browser workflows | eslint.config.js; tests/ |
| SonarQube | Static code analysis and server-side quality gate | sonar-project.properties |
| Trivy / npm audit | Vulnerabilities, secret scan, container scan | Actions workflow; Jenkinsfile |
| Docker / GitHub Container Registry | Build and store the frontend and optional API images | Dockerfile; Dockerfile.api; nginx.conf |
| Cosign / CycloneDX SBOM | Keyless image signing; component inventory | publish job; Jenkins verify stage |
| Kubernetes / Helm | Namespaced runtime, rolling deployments and rollback | helm/releasedesk/; scripts/deploy.sh |
| Jenkins | Verified production promotion and approval | Jenkinsfile |
| Prometheus / Alertmanager | Metrics collection and alert evaluation/routing | infra/monitoring-values.yaml |
| Grafana | Frontend and cluster metric dashboards | infra/grafana-dashboard.json |
| Dependabot | Weekly npm, action, and Docker updates | .github/dependabot.yml |

Delivery order: PR quality checks > reviewed merge to main > quality checks > Sonar gate > build frontend and API images > Trivy image gates > push to GitHub Container Registry > resolve digests > Cosign sign > SBOM > development rollout/smoke > test rollout/smoke > promotion artifact > Jenkins verification/rescan > production approval > production rollout/smoke > monitoring review.

A readable sha-COMMIT tag helps humans find an image. A digest identifies its content. Production uses repository@sha256:DIGEST, never latest. Jenkins does not rebuild the frontend. The production pipeline independently checks that the requested digest matches the artifact from a successful main GitHub Actions delivery run.

Frontend configuration that changes compiled JavaScript would create a different image. This demo has no environment-specific API endpoint. For a real app, use a validated runtime config endpoint or a separately mounted non-secret config file, rather than rebuilding during promotion. All browser-delivered configuration is public; VITE_* variables must never contain secrets.

## 3. Roles, Prerequisites, and Sizing

| Role | Duties | Access boundary |
| --- | --- | --- |
| Developer | Implement, run tests, open PR | No production credentials |
| Reviewer | Review source and delivery changes | Protected main approval |
| Platform administrator | Provision tools, runners, IAM, namespaces, DNS/TLS | Administrative setup only |
| Security owner | Quality policy, CVE exceptions, signature policy | Approve time-limited exceptions |
| Release manager | Verify evidence and approve production | Jenkins approval identity |
| On-call operator | Observe, investigate, roll back, record incident | Time-limited operational access |

Local prerequisites: Git, Node.js 22.23.4 or compatible newer Node 22 LTS, npm, Docker Desktop using Linux containers, Helm 3, kubectl, and a browser. Pipeline scripts require Bash/Linux; Windows users can use Git Bash or WSL for those scripts. PowerShell commands below are explicitly labeled. Kubernetes, Trivy, and Cosign are not needed just to run the frontend.

Suggested lab machine: 4 CPU cores, 16 GB RAM, 25 GB free disk; start tools selectively. A local Kubernetes cluster plus SonarQube, Jenkins, and monitoring may need more resources. Kubernetes dev/test can share a lab cluster in separate namespaces. Production should use a separate managed/private cluster and failure domains, not the developer's Docker Desktop cluster.

The Actions workflow targets linux/amd64. Match cluster node architecture; ARM-only clusters require a separately tested ARM or multi-platform publishing configuration. HPA requires metrics-server; persistent monitoring requires an available StorageClass. Helm/kubectl versions in the workflow are example pins: align kubectl within the supported version skew of YOUR cluster before remote deployment.

Accounts and network: GitHub admin/package access; SonarQube reachable from the scanner; Jenkins with a Linux agent; Kubernetes API reachable from the correct deployment runner; outbound HTTPS to npm, GitHub/GHCR, Trivy databases, and Sigstore services. Do not expose private cluster APIs, Jenkins, or SonarQube publicly just to make a hosted runner work.

Use a private/self-hosted runner for deploy jobs when the cluster API or SonarQube is private. Change ONLY the relevant runs-on fields to labels such as [self-hosted, linux, devtest-deploy] or an organization-approved runner group. Do not run untrusted PR code on production-capable agents. localhost in a hosted runner is the runner itself, not your workstation.

## 4. Run and Understand the Sample Frontend

Open the repository root in VS Code. In PowerShell, run these as separate commands:

```powershell
node --version
npm --version
npm ci
npm run lint
npm run api:test
npm run test:coverage
npm run sonar:test
npm run build
npx playwright install chromium
npm run test:e2e
npm run dev -- --port 5173 --strictPort
```

Open http://localhost:5173. If the port is occupied, choose another port and update the URL. npm ci uses the committed lockfile and fails if it disagrees with package.json. Do not fix that by disabling dependency checks; resolve the version mismatch and review the lockfile change.

![Figure 2. Real local desktop screenshot of the ReleaseDesk sample frontend.](screenshots/app-desktop.png)

Use Overview for sample environment versions, release path, and recent runs. Pipelines supports environment filters and search by title, commit, author, or run number. Open a run to see its details. Environments opens the corresponding sample pipeline filter. Toolchain lists the architecture components. By default these controls use sample data and do not call deployment APIs.

To display real GitHub Actions workflow runs for a **public repository**, set `VITE_GITHUB_REPOSITORY=owner/repository` in an untracked `.env.local` file and restart Vite. The dashboard then calls GitHub's unauthenticated public API and shows run status, commit, branch, trigger, duration, and a link to the run. It does not use tokens or access private repositories. Live mode intentionally hides the sample environment cards and release path; it does not report Jenkins, deployment, Kubernetes, or application health. API errors are shown, never masked with sample data. Do not put credentials in any `VITE_*` variable.

For optional server-side integrations, edit an untracked `.env.local` file with `VITE_GITHUB_REPOSITORY=owner/repository`, `VITE_GITHUB_API_MODE=server`, and server-only `GITHUB_REPOSITORY=owner/repository`. Set `GITHUB_TOKEN` only if GitHub access requires authentication; use a fine-grained token with Actions:read and Pull requests:read. To show Jenkins builds, also set `JENKINS_URL` (HTTPS), `JENKINS_JOB`, `JENKINS_USER`, and `JENKINS_TOKEN` using a read-only account. Start `npm run api:dev` in one terminal and `npm run dev -- --port 5173 --strictPort` in another. The API binds to loopback, and Vite proxies its same-origin `/api` routes. The dashboard can then show workflow jobs, pull requests, and Jenkins builds. These integrations are read-only; when the Kubernetes sidecar is enabled, the dashboard also reports Deployment rollout and frontend health, but does not deploy or change cluster state.

For hosted use, GitHub Actions builds the frontend mode from repository variables `VITE_GITHUB_API_MODE` (`server`) and `VITE_GITHUB_REPOSITORY`. GitHub Pages deliberately stays in public mode because it cannot host the private API. The Kubernetes API sidecar is disabled by default. Enabling it requires a TLS ingress with ingress-nginx external-auth URLs pointing at an administrator-managed OAuth2/OIDC proxy; Helm fails if those protections are missing, and rejects non-HTTPS URLs, URL credentials, and fragments. The chart creates a NetworkPolicy admitting dashboard traffic only from the configured ingress controller, a dedicated service account, and a namespace Role that can only read the ReleaseDesk Deployment. Configure the ingress controller namespace and pod labels to match your cluster. If monitoring is enabled, set the Prometheus namespace and pod selector; metrics ingress is restricted to those scraper pods. The API listens on the Pod IP for kubelet health checks; port 3001 is not exposed by the Service or allowed by the pod NetworkPolicy. Verify this behavior with your cluster CNI and node-probe setup. The projected short-lived token and CA mount only into the API container, not static NGINX. The API reports desired/ready replicas, rollout health, image, and the frontend `/healthz` probe. Store keys `github-token`, `jenkins-user`, and `jenkins-token` in the pre-provisioned Kubernetes Secret named by `api.existingSecret` (or an approved external secret manager), and grant only read permissions. Never place credentials in frontend variables, source, Helm values, or screenshots. If this API is not enabled/configured, keep the build mode `public`.

![Figure 3. Real local mobile screenshot; runs use a compact layout to keep controls within the viewport.](screenshots/app-mobile.png)

The unit coverage threshold is 90% for the small release-filter and public GitHub API integration modules; it is NOT a claim of 90% coverage across the entire React application. SonarQube explicitly excludes src/main.tsx from coverage calculation (not from static analysis) because this sample tests its UI through Playwright rather than instrumented component unit tests. Do not carry this exclusion into a real app without reviewing the coverage policy and adding component tests. Playwright checks rendering, mobile overflow, filtering/search, dialogs, navigation, and the mocked live-data view in Chromium on desktop and an emulated iPhone viewport. This is not full Safari, accessibility, load, or security certification.

Stop a foreground development server with Ctrl+C. The Docker runtime serves static files through NGINX on 8080; Vite is not used as a production server.

## 5. Configure GitHub and GitHub Container Registry

1. On GitHub, create a repository named releasedesk or your chosen name. Avoid initializing it with conflicting starter files if pushing this workspace. Choose private/public according to company policy. Environment protection features vary by plan and repository visibility.
2. The workflow publishes the frontend to `ghcr.io/akashkr101/releasedesk` and the read-only API to `ghcr.io/akashkr101/releasedesk-api` using `GITHUB_TOKEN`. Confirm the repository allows package write and determine package visibility. Private packages require Kubernetes imagePullSecrets.
3. Create a separate fine-grained GitHub token with package read permission for Jenkins and private cluster pulls. Never reuse a production write token.
4. Supply `GH_REPO` and `IMAGE_REPOSITORY` as Jenkins parameters for each promotion. Keep the Helm image defaults overridden by the pipeline's tested repository and digest.
5. Initialize and push from a terminal. Replace the placeholders in this command with your actual GitHub owner and repository; do not put them in source or command history as secret values:

```powershell
git init
git branch -M main
git add .
git commit -m "Add ReleaseDesk frontend and delivery reference"
git remote add origin https://github.com/YOUR_GITHUB_OWNER/YOUR_REPOSITORY.git
git push -u origin main
```

Configure credentials and environment rules BEFORE the first delivery run. An initial push without credentials may fail safely. Use Run workflow after setup, or make a reviewed change. Never include real credential files in git add; inspect git status before committing. The gitignore excludes common secret files but is not a substitute for secret review.

6. In GitHub Settings > Rules / Rulesets (or Branches), protect main: require PR review and the quality check; block force pushes and unauthorized direct pushes. Run the workflow once so its check name is selectable. Prefer CODEOWNERS requiring platform review for workflow, Jenkins, Helm, and deployment-script edits.
7. Allow the required Actions in organization policy. The teaching workflow uses readable release tags. Before production, replace external action tags with reviewed full commit SHAs and pin base-image digests. Dependabot helps maintain reviewed updates; it is not permission to auto-merge security-sensitive changes.

![Figure 4. GitHub Container Registry digest and token responsibilities; annotated illustration, not evidence of a registry push.](screenshots/guide-dockerhub.png)

## 6. Configure SonarQube and the Quality Gate

For a lab, infra/compose.yaml starts SonarQube with PostgreSQL and a Jenkins controller. It binds admin UIs only to the workstation's loopback address. Start SonarQube selectively; do not use the Compose lab as a production HA or security architecture.

1. Set SONAR_DB_PASSWORD directly in your terminal/session or secret manager using your organization's secure procedure. Do not commit an .env file or paste the password in this document. Then run:

```powershell
docker compose -f infra/compose.yaml up -d sonar-db sonarqube
docker compose -f infra/compose.yaml ps
```

2. Open http://localhost:9000 once ready. Complete the first-login password change locally. Create project key releasedesk, matching sonar-project.properties. Generate a project-analysis token; use it for SONAR_TOKEN. Store it only as a secret.
3. Create/assign a quality gate appropriate for the installed SonarQube edition: recommended new-code coverage at least 80%, new duplication at most 3%, no blocking new reliability/security issues, and reviewed security hotspots. Metric names and available gate conditions vary by edition/version. The repository DOES NOT automatically configure the server gate; the administrator must assign it.
4. Set the new-code definition and project permissions. SonarQube consumes coverage/lcov.info from the Actions quality artifact. Its gate applies to the actual configured analysis scope, not just the Vitest unit-test module.
5. The scan action sets sonar.qualitygate.wait=true and a 300-second gate timeout; a failed/unreachable gate blocks image publishing. Untrusted PRs do not receive Sonar credentials. Community edition capabilities differ from commercial PR/branch analysis; this sample scans main only.
6. For GitHub-hosted scanners, SONAR_HOST_URL must be an approved reachable HTTPS base URL. For a workstation lab SonarQube, use a private runner that can reach that host; do not set localhost:9000 on a remote runner. Never disable certificate verification to work around connectivity. The workflow validates SONAR_HOST_URL and SONAR_TOKEN before scanning and reports exactly which GitHub variable or secret is missing without printing credential values.

![Figure 5. SonarQube recommended gate policy and Trivy blocking policy; setup illustration, not actual scan results.](screenshots/guide-sonar.png)

If SonarQube fails due to vm.max_map_count, file-descriptor, disk, or memory limits, follow the official host prerequisites for your Docker/WSL/Linux platform. System-level changes may need administrator action; do not disable Elasticsearch bootstrap checks as a production workaround.

## 7. Configure GitHub Actions Secrets and Environments

![Figure 6. Exact GitHub secret and variable names, with separate development/test credentials; annotated setup illustration.](screenshots/guide-github.png)

In Repository Settings > Secrets and variables > Actions, create these entries. Names must match exactly:

| Name | Kind / scope | Value and responsibility |
| --- | --- | --- |
| SONAR_TOKEN | Repository secret | Sonar project-analysis token |
| SONAR_HOST_URL | Repository variable | Approved reachable SonarQube HTTPS URL |
| VITE_GITHUB_REPOSITORY | Repository variable | Optional owner/repository compiled into the frontend |
| VITE_GITHUB_API_MODE | Repository variable | Set to server only when the API sidecar and SSO are configured; Pages stays public |
| KUBE_CONFIG_B64 | development environment secret | Base64 of development namespace-limited kubeconfig |
| KUBE_CONFIG_B64 | test environment secret | Base64 of different test namespace-limited kubeconfig |
| DEV_EXTERNAL_SMOKE_URL | development environment variable | Optional HTTPS ingress base URL for external smoke checks |
| TEST_EXTERNAL_SMOKE_URL | test environment variable | Optional HTTPS ingress base URL for external smoke checks |
| DEPLOYMENT_SMOKE_BEARER_TOKEN | development/test environment secret | Optional read-only probe token, used only with the corresponding URL |

1. In Settings > Environments, create development and test BEFORE starting CD. An environment referenced by a workflow can otherwise be created automatically without protection or secrets.
2. Restrict both environments to main. Require test reviewers and prevent self-review where the GitHub plan supports them. Set administrator bypass policy deliberately. Repository visibility/plan can limit these features; verify the effective rules rather than assuming they are active.
3. Add the appropriate KUBE_CONFIG_B64 separately to each environment. The same name deliberately resolves to a different value. Do not store an administrator kubeconfig or ANY production kubeconfig in GitHub.
4. Base64 is encoding, not encryption. A PowerShell method to prepare a value in memory, without printing it, is:

```powershell
$kubeB64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes(".local/development.kubeconfig"))
```

Use your secure clipboard/secret-upload procedure to enter this value; clear the variable and clipboard afterward. Pipeline code decodes it into a restricted-permission temporary file and removes it after the job. Prefer workload identity / short-lived OIDC credentials in a real cloud deployment; the base64 kubeconfig is a provider-neutral teaching method.

5. GitHub default workflow permissions stay read-only. Only the image-signing job gets id-token: write for keyless Cosign. Do not switch to pull_request_target to give untrusted PRs access to secrets.
6. Confirm runners can reach SonarQube, GitHub Container Registry, and the corresponding Kubernetes API. Use isolated private runner groups when needed. Never make the production agent a dev/test or PR runner.

## 8. Kubernetes Bootstrap, RBAC, and Private Images

Administrative bootstrap is separate from deployment. Confirm the active context before any apply. The sample does not create, modify, or select your cloud cluster automatically.

```powershell
kubectl config current-context
kubectl cluster-info
kubectl get nodes
```

For a lab, enable Kubernetes in Docker Desktop or use a supported kind/minikube cluster. For real deployment, provision clusters, node pools, network, IAM, and storage through your platform team's infrastructure process. Production needs metrics-server for the configured HPA and enough nodes/capacity for availability; two replicas on one node do not provide failure-domain resilience.

1. As a cluster administrator, apply infra/bootstrap-rbac.yaml. It creates the three namespaces and a reusable ClusterRole; it deliberately does not grant that role cluster-wide or create credentials automatically.

```powershell
kubectl apply -f infra/bootstrap-rbac.yaml
```

2. For each environment, create a deployment identity and a RoleBinding in ONLY that namespace. Example for development:

```powershell
kubectl create serviceaccount releasedesk-deployer -n releasedesk-development
kubectl create rolebinding releasedesk-deployer --clusterrole=releasedesk-deployer --serviceaccount=releasedesk-development:releasedesk-deployer -n releasedesk-development
kubectl auth can-i create deployments --as=system:serviceaccount:releasedesk-development:releasedesk-deployer -n releasedesk-development
kubectl auth can-i create deployments --as=system:serviceaccount:releasedesk-development:releasedesk-deployer -n releasedesk-production
```

Expected: yes for development; no for production. Repeat with a different identity/binding for test. On a separate production cluster, apply the relevant namespace/ClusterRole there and create ONLY the production RoleBinding/identity. The bootstrap file creates all namespaces if used unchanged; that is harmless for the lab but production administrators should trim the bootstrap to their cluster's scope.

3. Obtain an approved kubeconfig per identity containing the correct HTTPS API server and CA certificate. kubectl create token can issue a time-limited ServiceAccount token in a lab; it expires and must be renewed before later runs. Do not create indefinite administrator tokens or use insecure-skip-tls-verify. Cloud OIDC/workload-identity integrations are preferred and require provider-specific changes to the deploy credential step.
4. The deployer role can manage Helm release Secrets in its namespace; that is required for Helm's default storage driver. This also grants access to other Secrets in that namespace, so dedicate namespaces to this application. Avoid sharing sensitive workloads there. Tighten pods/log and other verbs to your operational requirements if necessary.
5. Private GHCR images need a read-only docker-registry Secret named ghcr-pull in EACH target namespace. Use the organization's secret manager or create it with kubectl through a secure procedure; do not put a token literal in shell history. Set imagePullSecrets to [{name: ghcr-pull}] in the corresponding values file.
6. Install the ingress controller that matches ingress.className; configure DNS, then a TLS Secret or cert-manager certificate. Ingress is OFF in the supplied values so a lab can use port-forwarding. For production, explicitly set enabled=true, your real host, and tlsSecret. Merely naming an ingress class does not install a controller.
7. Enable monitoring only AFTER the Prometheus Operator CRDs exist. The default is false to avoid first-run CRD failures. A deploy job does not have permissions to create namespaces or cluster-wide tooling; administrators bootstrap them first. Set `monitoring.namespace` and `monitoring.podSelector` to the Prometheus scraper pods; NetworkPolicy restricts exporter access to that selector.

The optional API sidecar is also off by default. For each environment where it is approved, configure `api.enabled`, `api.githubRepository`, TLS ingress, and ingress-nginx external-auth `url` and `signInUrl` values; set the ingress controller namespace and pod labels to match your cluster. The NetworkPolicy admits dashboard ingress only from that controller. If monitoring is enabled, configure the Prometheus namespace and pod selector too; the metrics port is allowed only from those scraper pods. Use a CNI that enforces NetworkPolicy. Provision the OAuth2/OIDC proxy and Kubernetes Secret separately. The API listens on the Pod IP for kubelet health checks, while its 3001 port is not exposed through the Service or admitted by the pod NetworkPolicy. Validate this with the target CNI. The delivery workflow and Jenkins promote its independently scanned and signed immutable digest together with the frontend digest.

The server-mode dashboard shows the latest ten Jenkins production builds, result, timestamp, and build link. Prometheus rules cover NGINX and exporter health, missing deployment metrics, incomplete rollouts, unavailable replicas, and replica availability below 99% for five minutes. This is a replica-capacity signal, not a user-facing availability SLO; NGINX `stub_status` provides no HTTP error rate or latency. Verify Prometheus rule selection and Alertmanager notification delivery in the target monitoring installation.

Optional external deployment verification is configured with GitHub environment variables `DEV_EXTERNAL_SMOKE_URL` / `TEST_EXTERNAL_SMOKE_URL` and secret `DEPLOYMENT_SMOKE_BEARER_TOKEN`; production uses Jenkins global environment `PROD_EXTERNAL_SMOKE_URL` and Secret Text credential `production-smoke-token`. When configured, the deployment job checks the public HTTPS health and frontend routes without following redirects and rolls back if either fails. The local in-cluster smoke check still runs regardless.

## 9. Container Build, Scan, and Signature

Run the sample container locally without publishing it:

```powershell
docker build -t releasedesk:local .
docker run --rm -p 127.0.0.1:8080:8080 releasedesk:local
```

Open http://localhost:8080 and http://localhost:8080/healthz. The health endpoint returns ok. The final image runs as UID 101, not root. Kubernetes adds read-only root filesystem, dropped capabilities, resource limits, readiness/liveness probes, and a temporary writable /tmp volume.

Actions uses docker build-push-action to build/load ONE linux/amd64 image, Trivy scans that local image and blocks HIGH/CRITICAL findings, then docker push publishes it. The digest is read back from GitHub Container Registry. Cosign signs repository@digest with GitHub's OIDC identity. Trivy creates sbom.cdx.json as a CycloneDX inventory artifact.

The Jenkins verifier expects the certificate identity https://github.com/YOUR_OWNER/YOUR_REPO/.github/workflows/ci-cd.yml@refs/heads/main and issuer https://token.actions.githubusercontent.com. Renaming the workflow or changing the trusted branch requires reviewing/updating this policy. Keyless signing needs approved access to Sigstore services; do not use offline or signature-bypass flags casually.

Image signing and an SBOM are implemented; a formal SLSA certification or signed test attestation is NOT claimed. The GitHub artifact/run check is the tested-promotion evidence in this sample. For stricter supply-chain requirements, add signed attestations binding test evidence to the digest and enforce them at cluster admission.

Mutable base-image tags are convenient for this lab but not fully reproducible across time. The runtime build runs apk upgrade --no-cache as root to consume fixed Alpine packages, then returns to UID 101; it never runs the application as root. The initial local runtime scan found 13 HIGH/CRITICAL OS vulnerabilities; after this package update the built final image passed Trivy 0.69.3 with zero HIGH/CRITICAL findings against the downloaded database. This result is point-in-time and specific to the final image, not the builder stage or the unmodified base tag. For real releases, pin an approved patched base digest/package snapshot through a reviewed refresh process. Scanner databases also change; a previously accepted image can fail a later production rescan. Editor base-tag vulnerability warnings can describe the unpatched base even when the final image is patched; scan the actual final digest and do not suppress legitimate findings.

## 10. Execute CI and Dev/Test CD in GitHub Actions

![Figure 7. Expected workflow graph and evidence locations; annotated guide screenshot, not a real successful Actions run.](screenshots/guide-actions.png)

1. Make a small frontend change on a feature branch. Run local lint/tests/build. Push the branch and open a PR against main.
2. Open the PR's Checks tab. The Quality and browser tests job installs locked dependencies, lints, tests the API and Sonar preflight, runs scoped coverage, builds, installs Chromium, runs browser tests, runs npm audit at HIGH severity, and scans repository vulnerabilities/secrets with Trivy.
3. Fork/untrusted PRs do not scan with the Sonar token, publish, sign, or deploy. A PR quality failure must be fixed before review/merge. The post-merge Sonar gate can still block release publishing even when PR tests were green.
4. Merge after required review. In Actions, open Frontend CI and dev-test CD. main executes quality and Sonar, followed by publish, development, then test. workflow_dispatch on a non-main branch does not publish/deploy.
5. Approve the test environment if configured. Each deploy runs helm lint and helm upgrade --install --atomic --wait --timeout 5m, waits for rollout, and port-forwards the service for health/root-document smoke checks. A dev failure prevents test; a test failure prevents creating the promotion candidate.
6. Confirm the ENTIRE workflow conclusion is success, not merely one green job. Download quality-evidence, container-sbom, and production-candidate. Open promotion.json and note repository, commit, frontend and API image repositories/digests, runId, and testPassed=true.
7. Record the run URL and ID. The step summary prints the image@digest and promotion instructions. Candidate retention is 30 days; promote within retention or run a new reviewed delivery workflow.
8. The smoke test checks the internal service's health and HTML root. It does not prove DNS/TLS, browser execution on the deployed URL, backend API behavior, or external ingress availability. Before a real release, add deployment-URL browser tests, API contract tests if applicable, and external synthetic checks.

The concurrency group serializes main runs; it cancels stale PR quality runs only. Do not add a second deployment workflow/job that bypasses this ordering. Dev/test deployments run on Actions infrastructure but their applications remain in Kubernetes after the temporary runner exits.

## 11. Configure the Jenkins Production Controller and Agent

Start the lab controller selectively:

```powershell
docker compose -f infra/compose.yaml up -d jenkins
```

Open http://localhost:8081. Read the initial admin password directly in your terminal using Jenkins' documented unlock procedure; never paste it into chat or this SOP. Complete setup, install supported plugins, create a non-default administrator, disable anonymous access, and use HTTPS/SSO in a real installation.

The Compose Jenkins service is a CONTROLLER ONLY. It does not have Docker socket access, kubectl, Helm, Trivy, or Cosign and cannot deploy by itself. Set controller executors to zero for production. Add a separate Linux agent reachable from the controller and the private production cluster; use SSH or WebSocket agent setup with secret handled directly in the terminal/UI.

1. Install supported Jenkins LTS and compatible Java (the lab uses JDK 21). Verify current Jenkins Java requirements before upgrading. Install/update Pipeline, Pipeline: Declarative, Pipeline: Input Step, Git, Credentials Binding, and Timestamper plugins; Pipeline Graph View is optional for visualization.
2. Add the Linux agent with label releasedesk-prod. Give it Node.js 22.23.4+, Git, Bash, curl, unzip, Docker CLI/approved registry access, Helm 3, version-compatible kubectl, Trivy, and Cosign. Verify each command as the agent service user. Pin and refresh tools through a reviewed agent image/process.
3. A local Docker socket grants effectively root-level host control. Do not mount it into a shared controller or PR agent. This production job uses Docker CLI only for registry login; select a credential helper or isolated agent architecture appropriate for your organization.
4. Create a folder-scoped job and credentials. Lock permissions so only platform admins can Configure or Replay the production job. Give approved operators Build rights and release managers approval rights. Pipeline input's submitter is a real user-ID list or external SSO group; replace release-managers with valid identities. Administrators can have bypass powers; audit and restrict them.

| Credential ID | Jenkins kind | Required value / permission |
| --- | --- | --- |
| github-read-actions | Secret text | Fine-grained GitHub token: Actions read on selected repo; repository metadata read |
| github-registry-read | Username with password | GitHub username plus package read token |
| production-kubeconfig | Secret file | Production namespace-limited kubeconfig with valid CA and reachable API |
| production-smoke-token (conditional) | Secret text | Read-only bearer token for the configured production HTTPS smoke URL |
| github-scm-read (optional) | SCM-supported credential | Private repository clone access for checkout scm; separately configure in job |

5. If external production smoke checks are reachable from the production agent, set `PROD_EXTERNAL_SMOKE_URL` in trusted Jenkins configuration. The job then requires the `production-smoke-token` credential; leave the URL unset to disable the external check.
6. New Item > Pipeline > Pipeline script from SCM > Git. Enter YOUR repository URL, private SCM credential if required, Branch Specifier */main, and Script Path Jenkinsfile. Do not configure it to build pull requests or arbitrary user-selected revisions. The trusted main Jenkinsfile defines GH_REPO and IMAGE_REPOSITORY; edit their placeholders through review.
7. Save. On the first build Jenkins may register parameters and fail safely because they are empty. Then use Build with Parameters. No webhook is required for this manual-promotion reference. An optional authenticated automation bridge can trigger Jenkins after test success, but approval and evidence verification must remain.
8. Before production setup, validate the Declarative pipeline with `npm run jenkins:lint` from a trusted environment that can reach the Jenkins controller. Configure only `JENKINS_URL` and an optional read-only `JENKINS_USER` / `JENKINS_TOKEN` pair; never pass these values to pull-request jobs.

![Figure 8. Jenkins agent, credential IDs, and Build with Parameters fields; annotated illustration, not a screenshot of a running Jenkins controller.](screenshots/guide-jenkins.png)

## 12. Promote to Production with Jenkins

Pre-release checklist: approved change record; successful main workflow; correct candidate artifact/run ID; no HIGH/CRITICAL vulnerabilities in current scan; valid image signature; production capacity; known rollback revision; working monitoring; maintenance/release window agreed.

1. Open ReleaseDesk-production > Build with Parameters. Enter GH_RUN_ID from the successful Actions run and the frontend and API repositories/digests from promotion.json. Each digest must be sha256: followed by exactly 64 lowercase hexadecimal characters. Do not type a tag, abbreviated digest, full command, or arbitrary image repository.
2. The candidate verifier calls GitHub's API with a read-only credential. It requires success, main, non-PR event, the exact workflow path, a non-expired production-candidate artifact, and matching repository, commit, both image repositories/digests, run ID, and test result. Missing/expired artifacts, wrong workflow runs, or a different digest stop the pipeline.
3. Jenkins logs into GHCR with a read token, verifies the exact Actions/main Cosign identity, and reruns Trivy against both digests. It does not rebuild. A revoked/expired credential, bad signature, registry failure, or new severe vulnerability blocks approval/deployment.
4. At Production approval, an authorized release manager reviews the candidate/change evidence and selects Proceed or Abort. Verify your real SSO group membership works. Record the approval identity and timestamp from Jenkins in the change record; do not claim APPROVED_BY is automatically propagated beyond the input step in this reference.
5. Deploy production executes the SAME deploy.sh with the production kubeconfig and values-production.yaml. This performs a Helm atomic rolling upgrade, rollout wait, and internal service smoke checks. HPA begins with at least two replicas; PDB requires one available pod during voluntary disruption. These do not eliminate application bugs or protect against all node failures.
6. On success, verify actual image digest, ready replicas, external URL, and monitoring. Use your operator credential and correct context:

```powershell
kubectl get deployment releasedesk -n releasedesk-production
kubectl get pods -n releasedesk-production
kubectl get deployment releasedesk -n releasedesk-production -o jsonpath='{.spec.template.spec.containers[0].image}'
helm history releasedesk -n releasedesk-production
```

Expected image: the same GHCR repository@digest recorded in the successful test run. Browser-load the real production HTTPS URL and exercise the main user flows; check ingress certificates and backend integrations separately.

7. Review Grafana over an agreed stabilization window (example: 15 minutes, adjusted to risk/traffic), then close the change only after the application owner and operator agree the release is healthy. Save run IDs, digest, Helm revision, scan/SBOM, approval, and relevant redacted screenshots.

An artifact age limit beyond 30-day retention and a production freeze-calendar check are not enforced in this sample. Implement your organization's policy before relying on this flow for real change control. Restrict Jenkins Restart from Stage/Replay and any bypass path; a hardened job must not let operators skip verification or approval.

## 13. Install Prometheus, Alertmanager, and Grafana

Administrative installation; confirm cluster context first. Use the release name monitoring because ServiceMonitor and PrometheusRule labels in the application chart use release: monitoring.

1. Create monitoring namespace. Create a Secret named grafana-admin there with keys admin-user and admin-password using your secure secret-management procedure. infra/monitoring-values.yaml refers to this existing Secret and contains no password.
2. Add the official chart repository, select an approved version compatible with the target Kubernetes version, and record/pin it. Run separately:

```powershell
kubectl create namespace monitoring
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo update
helm search repo prometheus-community/kube-prometheus-stack --versions
```

Set MONITORING_CHART_VERSION to the reviewed version, then install:

```powershell
helm upgrade --install monitoring prometheus-community/kube-prometheus-stack --namespace monitoring --version $env:MONITORING_CHART_VERSION -f infra/monitoring-values.yaml --wait --timeout 10m
kubectl get pods -n monitoring
kubectl get crd servicemonitors.monitoring.coreos.com prometheusrules.monitoring.coreos.com
```

StorageClass must support the supplied PVCs. For a disposable lab without dynamic storage, explicitly override Grafana persistence and Prometheus storage through reviewed lab values; do not use ephemeral storage as a production data-retention strategy. Deploy monitoring separately per cluster; a shared lab cluster can collect all three application namespaces.

3. Set monitoring.enabled: true in the environment values files after CRDs exist, and release a new reviewed configuration change through the corresponding pipeline. This adds the NGINX exporter sidecar, metrics Service port, ServiceMonitor, and alert rules. Pin the exporter image digest for production.
4. Provision the bundled dashboard through Grafana's sidecar. These commands create/update only the dashboard ConfigMap, not the Grafana password:

```powershell
kubectl create configmap releasedesk-dashboard --from-file=releasedesk.json=infra/grafana-dashboard.json -n monitoring --dry-run=client -o yaml | kubectl apply -f -
kubectl label configmap releasedesk-dashboard grafana_dashboard=1 -n monitoring --overwrite
```

5. Port-forward Grafana and Prometheus in separate operator terminals, or use an authenticated TLS ingress. Service names can vary with a different chart release; confirm with kubectl get svc -n monitoring:

```powershell
kubectl port-forward svc/monitoring-grafana -n monitoring 3000:80
kubectl port-forward svc/monitoring-kube-prometheus-prometheus -n monitoring 9090:9090
```

6. Open http://localhost:3000 and sign in with the secret-managed administrator or SSO identity. Locate ReleaseDesk - Kubernetes frontend; select the Prometheus datasource and namespace. Open Prometheus at http://localhost:9090 > Status > Targets and ensure the application exporter target is UP.

![Figure 9. Monitoring scrape path and PromQL verification guide; no fabricated production telemetry is shown.](screenshots/guide-monitoring.png)

## 14. Metrics, Alerts, and Release Acceptance

| Signal | Included query / source | Interpretation |
| --- | --- | --- |
| Exporter target | up{service="releasedesk"} | 1 means Prometheus can scrape; not necessarily app healthy |
| NGINX responding | nginx_up | 1 means exporter can reach local NGINX status |
| Ready replicas | kube_deployment_status_replicas_available | Compare with desired replicas/HPA |
| Request throughput | sum(rate(nginx_http_requests_total[5m])) | Requests per second; must use rate on counter |
| Active connections | nginx_connections_active | Current NGINX connections |
| CPU / memory | container CPU usage and memory working set | Cluster exporter/kubelet metrics with correct labels |

Included alerts: ReleaseDeskExporterUnavailable after 5 minutes of failed scrapes; ReleaseDeskNGINXDown after 2 minutes of NGINX failure. These do not detect every failure; a removed target can disappear rather than produce up=0. Add absent-series, zero-ready-replicas, and external blackbox probe alerts for production. Evaluate target scrape intervals and alert durations against your response objective.

Alertmanager is installed but an actual Slack, Teams, email, PagerDuty, or Opsgenie receiver is NOT configured: receiver destinations, credentials, and routing are organization-specific. Configure them using secrets, route critical/warning severities, test firing and resolution, and document who receives each alert. A default/no-op receiver does not provide operational paging.

The NGINX OSS stub_status exporter does NOT expose HTTP 4xx/5xx breakdown or request latency percentiles. Use ingress-controller metrics, structured logs, OpenTelemetry where appropriate, and external synthetic probes for error-rate/latency/user availability SLOs. A static sample frontend has no backend tracing service to instrument.

Acceptance example: requested digest matches test; replicas are ready; public HTTPS works; core user flows pass; exporter/NGINX signals are healthy; no unexpected restarts; resource trends stable; on-call confirms alert delivery; application owner signs off. No universal SLO or "market standard" is asserted: choose measurable thresholds based on the real service.

## 15. Rollback and Incident Procedure

Helm --atomic automatically rolls back an UPGRADE when its Kubernetes readiness/wait stage fails. A failed FIRST install can be uninstalled by atomic behavior; there is no previous release to restore. A smoke failure AFTER Helm succeeds does NOT automatically roll back in this sample: stop promotion and have an authorized operator decide/execute rollback. Jenkins is marked failed and points operators to this distinction.

1. Stop/hold further release runs. Confirm production cluster context, namespace, incident severity, and last known-good digest/Helm revision. Notify the release manager and on-call owner.
2. Gather evidence BEFORE changing state: Jenkins console, GitHub run ID, promotion artifact, current/previous image digests, Helm history, pod descriptions, recent logs, events, and Grafana. Redact secrets/user data.

```powershell
helm history releasedesk -n releasedesk-production
kubectl get pods -n releasedesk-production
kubectl describe deployment releasedesk -n releasedesk-production
kubectl logs deployment/releasedesk -c frontend -n releasedesk-production --tail=100
kubectl get events -n releasedesk-production --sort-by=.lastTimestamp
```

3. Replace PREVIOUS_GOOD_REVISION with the verified healthy revision. Use an authorized operator credential, not GitHub's dev/test identity:

```powershell
helm rollback releasedesk PREVIOUS_GOOD_REVISION -n releasedesk-production --wait --timeout 5m
kubectl rollout status deployment/releasedesk -n releasedesk-production --timeout=120s
```

4. Confirm restored digest, internal health endpoint, external HTTPS, main user flows, replicas, and monitoring. Retained image digests and registry read access are prerequisites for rollback.
5. Record the incident, rollback approver, commands, revision, timings, and impact. Open a reviewed fix PR. Do not manually overwrite registry tags or rebuild an old commit and call it the same tested artifact.

For real apps with database/schema changes, reverting a frontend image may not restore compatibility. This sample has no database migrations. Plan backward-compatible migrations and a separate recovery strategy before adding a backend. Define RTO/RPO and rehearse rollback on test, including bad images, expired credentials, and unreachable dependencies.

## 16. Troubleshooting by Symptom

| Symptom | Likely cause | Action / evidence |
| --- | --- | --- |
| npm ci fails | Node/peer mismatch or lockfile drift | Check Node, package versions, and lockfile; do not force install |
| Sonar cannot connect | Runner network/DNS/TLS or localhost misuse | Verify URL from the scanner network and valid certificate |
| Sonar coverage gate fails | Missing LCOV, wrong analysis scope, insufficient tests | Verify quality artifact coverage/lcov.info and project gate |
| Trivy blocks | Severe CVE/secret; stale base image; DB changed | Read finding, update dependency/base, rerun; use approved expiring exceptions only |
| GHCR unauthorized | Wrong username, token scope, expiry, package visibility | Verify Actions package write vs Jenkins/cluster package read permissions |
| Cosign verify fails | Wrong identity/issuer/digest, missing signature, registry/Sigstore access | Match workflow path/main and exact signed image; never bypass verification |
| Jenkins agent offline | Label mismatch, Java/agent connection/network | Check releasedesk-prod node and service-user tool PATH |
| Jenkins candidate rejected | Wrong run, failed workflow, expired artifact, different digest | Use production-candidate from a successful main delivery run |
| Approval cannot proceed | submitter group is not a real identity | Replace release-managers with valid SSO group/user IDs |
| Kubernetes Forbidden | Missing RoleBinding or wrong namespace/credential | kubectl auth can-i; never replace with cluster-admin as a shortcut |
| ImagePullBackOff | Missing pull secret, wrong repo/digest, rate limit, architecture | Inspect pod events and namespace imagePullSecrets |
| Pod crash/readiness timeout | NGINX config, permission/volume, resource limits | Describe pod; read frontend logs; check /tmp and health endpoint |
| HPA unknown CPU | metrics-server absent or resource requests missing | Install compatible metrics-server; inspect kubectl top and HPA |
| Ingress 404/TLS failure | Controller/class/DNS/host/TLS not configured | Check ingress/controller services and certificate, not just pod readiness |
| ServiceMonitor not found | CRDs absent or monitoring.enabled premature | Install monitoring stack first, then enable application monitoring |
| Grafana no data | Wrong namespace/datasource/selectors or target missing | Verify Prometheus targets and actual metric label sets |
| Monitoring PVC pending | StorageClass/capacity/permissions | Inspect PVC events and approved storage provider |
| Alerts never arrive | Receiver/routing/secret not configured | Test Alertmanager receiver firing and recovery delivery |
| Docker compose interpolation error | SONAR_DB_PASSWORD missing | Set it securely for the lab; do not embed it in Compose/source |

## 17. Additional Contemporary Tools and Production Hardening

These are commonly used ecosystem options, not a live market-share ranking, exhaustive list, or promise that every organization needs every tool. Core requested tools are implemented above; the following extensions are OPTIONAL and are not installed by this sample.

| Tool / practice | Why add it | Integration / caution |
| --- | --- | --- |
| Terraform or OpenTofu | Repeatable clusters, network, registry, IAM | Separate infrastructure repo; remote state, locking, least-privilege apply |
| Argo CD or Flux | Reconciliation and GitOps visibility | Alternative deployment owner; Jenkins may approve a manifest PR, but do not let both systems race Helm updates |
| Kyverno or OPA Gatekeeper | Admission policy | Enforce signed images, non-root, allowed registries; test policies first |
| External Secrets Operator / Vault | Central secret delivery and rotation | Provider IAM, separate secret scopes, no browser secrets |
| cert-manager | TLS lifecycle | Configure issuer/DNS permissions and renewal alerting |
| Grafana Loki + Alloy | Centralized logs and collection | Redaction, retention, multi-tenancy; use current Alloy rather than a new Promtail deployment |
| OpenTelemetry + Tempo | Traces across real frontend/backend flows | Instrument actual APIs; privacy and sampling controls |
| Prometheus blackbox exporter | External HTTP/TLS availability | Probe production ingress; alert on missing probes and certificate expiry |
| OWASP ZAP / axe-core / Lighthouse CI | DAST, accessibility, performance budgets | Authenticated non-production targets and approved scan scope |
| Argo Rollouts / Flagger | Canary or blue/green strategies | Real traffic routing plus reliable metric gates before automatic promotion |
| GitHub CodeQL / secret protection | Additional code and credential analysis | Language/edition/license support; supplement rather than replace existing gates |
| Artifact attestations / SLSA practices | Stronger build/test provenance | Bind source, builder, tests, and digest; enforce policy, not just generate files |
| Backstage / service catalog | Ownership and runbook discoverability | Useful at team scale; not needed to run this frontend |

Mandatory before treating this as a real production solution: reviewed action/tool/base-image pins; actual account/cluster setup; valid least-privilege short-lived identities; isolated production agents; restrictions on Replay/Restart-from-Stage/bypass; trusted pipeline source review; network policies; TLS/SSO; real quality gate; real notification routing; deployment-URL tests; external availability alerts; tested rollback; backups and restore exercises for Jenkins, SonarQube/PostgreSQL, monitoring, and cluster configuration.

The reference RBAC and Helm chart are not a complete tenant-isolation/security baseline. Add Pod Security Admission, organization-specific NetworkPolicies, egress controls, registry policies, quotas, and secret protection. A static frontend serving healthz can be alive while user functionality is broken; use application-specific acceptance tests.

Supply-chain modernization included now: Dependabot, unprivileged runtime, minimal workflow permissions, Trivy secret/vulnerability scanning, CycloneDX SBOM, keyless Cosign signing, digest-only promotion, and production revalidation. Compliance, high availability, or certification requires additional organizational controls and evidence.

## 18. Validation, Evidence, and Handover Checklist

Local validation performed during creation: production frontend build passed; ESLint passed; four unit tests passed with 100% coverage of the release-filter module; six Playwright desktop/mobile checks passed; production Helm chart lint passed with monitoring and ingress enabled; GitHub Actions syntax and embedded shell scripts passed actionlint/shellcheck; Docker image built successfully and ran with a read-only root filesystem. Health and app HTML returned HTTP 200 with nosniff and the intended cache policy. App images are real local browser captures. Remote CI/CD, server-side Sonar gates, registry push/sign, Jenkins approvals, Kubernetes rollouts, and live Prometheus/Grafana have not been executed against your infrastructure. Jenkinsfile has not been validated by a live Jenkins controller.

Reproduce checks locally using the commands in section 4. The Actions workflow executes the same npm gates. npm reported seven moderate development-tooling advisories after dependency modernization; no HIGH/CRITICAL npm advisories at that check. This is a point-in-time result, not a permanent clean bill of health. The pipeline fails HIGH/CRITICAL; review moderate findings rather than silently ignoring them.

TypeScript setup note: the registry's latest TypeScript 7.0 was rejected by the installed typescript-eslint peer range (<6.1); this project uses the compatible TypeScript 6.0 line and the committed npm lockfile. Vite/Vitest were upgraded to the versions actually available from the registry during setup. Tool versions are concrete tested project versions, not a claim that all versions are universally current or compatible with your cluster.

| Handover item | Required evidence | Owner |
| --- | --- | --- |
| Local app and test results | Build output, unit/browser report, desktop/mobile screenshots | Developer |
| GitHub protection and environments | Redacted settings captures and effective rules | Repository admin |
| SonarQube gate | Assigned gate, successful analysis, LCOV ingestion | Quality owner |
| GHCR image | Exact tested digest, signature verification, SBOM | Platform/security |
| Dev/test release | Successful Actions run and production-candidate JSON | Platform |
| Jenkins trust and approval | SCM/main settings, permissions, agent, approved job run | Jenkins admin/release manager |
| Production deployment | Digest, ready replicas, external URL and business-flow checks | Operator/application owner |
| Monitoring and alert delivery | UP target, populated dashboard, received test alert | SRE/on-call |
| Recovery | Test rollback result, backups/restore evidence, incident runbook | Platform/on-call |

Document rebuild: run npm run test:e2e to refresh app screenshots, node scripts/capture-guide.mjs to refresh labeled guide images, and npm run docs to generate docs/ReleaseDesk-CI-CD-SOP.docx. Edit docs/SOP.md as the document source. Review the Word layout in Microsoft Word or LibreOffice before publishing your organization-specific revision.

Stop disposable lab services with docker compose -f infra/compose.yaml stop. Do not run down -v unless deliberately deleting lab data; it removes persisted databases/controller data. Do not uninstall monitoring or production workloads as part of routine local cleanup.

## 19. Hourly Health Agent and Failure Reports

An unattended checker is included in .github/workflows/health-agent.yml and scripts/health-agent.mjs. It runs hourly at minute 17 (UTC) from GitHub's default main branch, or manually through Actions. It is NOT running remotely until this code is pushed, Actions/Issues enabled, endpoints and read-only credentials configured, and the workflow tested.

The agent checks project lint, unit coverage, build, browser tests, and severe npm advisories; the latest completed main delivery; dev/test/production healthz; the Jenkins production job's latest completed result; SonarQube gate; GHCR reachability; Prometheus targets; Grafana database; and available/updated Kubernetes application replicas in all three environments. Missing configuration is UNCONFIGURED and blocks green status. This is bounded supervision, not a promise to check every infrastructure component or application transaction.

Set repository variables HEALTH_DEV_URL, HEALTH_TEST_URL, HEALTH_PROD_URL, HEALTH_JENKINS_URL, HEALTH_SONAR_URL, HEALTH_REGISTRY_URL, HEALTH_PROMETHEUS_URL, HEALTH_GRAFANA_URL, HEALTH_K8S_DEV_URL, HEALTH_K8S_TEST_URL, and HEALTH_K8S_PROD_URL. Exact API paths, expected JSON contracts, optional Authorization-header secrets, and private-runner guidance are documented in docs/HEALTH-AGENT.md. Do not reuse deployment credentials: Kubernetes monitor identities need only get on the named Deployment in their own namespace. Monitoring must not deploy or restart production.

Every completed run writes health-reports/latest.md and latest.json, a workflow summary, and a 14-day report artifact. FAIL or UNCONFIGURED creates a bot-owned GitHub incident issue. Subsequent runs update that issue; state changes add comments; complete recovery comments and closes it. Unchanged failures do not send repeated hourly comments. A later regression opens a new issue. The workflow token needs contents:read, actions:read, issues:write. No extra reporting account or personal token is needed for same-repository Actions reporting.

To receive reports by email, enable GitHub email notifications and watch repository Issues or subscribe to the incident. A bot-created issue does not automatically email every owner. Manually run Actions > ReleaseDesk hourly health agent > Run workflow > main. Confirm the summary, report artifact, issue, and actual mailbox receipt. Test with an invalid TEST health path, verify an incident without duplicates, restore the path, and verify recovery. Do not disrupt production for this test.

The agent has isolated mocked tests: npm run health:test. Local checks can be run with npm run health:check; absent endpoints intentionally exit nonzero. Mocked tests do NOT validate a real hosted schedule, private endpoint, GitHub issue permission, or email delivery. GitHub scheduling may be delayed or disabled and cannot report its own full outage reliably. Use independent missing-run monitoring and Prometheus/Alertmanager for continuous paging. Image Trivy/Cosign checks remain delivery gates, not hourly rescans.

The companion .github/agents/releasedesk-ops.agent.md defines ReleaseDesk Operations in VS Code Copilot's agent picker. It is a read/search-only investigator for supplied reports, not a background daemon. It cannot independently schedule, send notifications, execute commands, edit code, or remediate infrastructure. Read docs/HEALTH-AGENT.md for the complete activation checklist and limitations.

Implementation validation: 12 isolated checker tests, ESLint, and workflow actionlint passed. The local checker generated real reports, correctly returning UNCONFIGURED for absent services and FAIL for a Windows Vitest coverage/.tmp file-lock error despite passing test assertions. Lint, build, browser tests, and severe npm audit passed in that invocation. Do not equate this local report with a configured remote schedule, tested GitHub issue creation, or verified email delivery. Preserve nonzero command exits as failures; investigate file locks rather than weakening checks.

## 20. Official References and Glossary

Consult current official documentation before upgrades; provider-specific identity, networking, feature availability, and supported versions change. The workflow, source, and this SOP are the reference implementation; illustrative form layouts are not an exact guarantee of vendor UI labels.

GitHub Actions and environment protection:
https://docs.github.com/en/actions
https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments

Jenkins Pipeline and secure operation:
https://www.jenkins.io/doc/book/pipeline/syntax/
https://www.jenkins.io/doc/book/security/

GHCR and Kubernetes:
https://docs.docker.com/docker-hub/
https://kubernetes.io/docs/home/
https://helm.sh/docs/

SonarQube, Trivy, and Cosign:
https://docs.sonarsource.com/sonarqube-server/
https://aquasecurity.github.io/trivy/latest/docs/
https://docs.sigstore.dev/cosign/

Monitoring:
https://prometheus-community.github.io/helm-charts/
https://prometheus.io/docs/
https://grafana.com/docs/grafana/latest/

CI: Continuous Integration; merge-ready build/test feedback. CD: Continuous Delivery/Deployment; staged release automation with the approval policy defined here. Artifact: output of a build/test job. Digest: content-addressed image identity. SBOM: Software Bill of Materials. SAST: static application security testing. DAST: dynamic application security testing. RBAC: role-based access control. OIDC: OpenID Connect for identity federation. Namespace: Kubernetes namespaced resource boundary, not a complete security boundary by itself. Helm revision: stored release version for history/rollback. PromQL: Prometheus query language. SLO: service level objective. RTO/RPO: recovery time/recovery point objectives.