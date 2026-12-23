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

The health-agent authentication secrets are documented in `HEALTH-AGENT.md`.

## Jenkins parameters and credentials

Create a pipeline from the repository's main branch. Enter per-release values in **Build with Parameters**:

| Input | Example | Rule |
| --- | --- | --- |
| `GH_REPO` | `owner/releasedesk` | One owner/repository pair |
| `IMAGE_REPOSITORY` | `ghcr.io/owner/releasedesk` | GitHub Container Registry repository |
| `GH_RUN_ID` | Successful Actions run ID | Successful main delivery only |
| `IMAGE_DIGEST` | `sha256:<64 hex>` | Exact tested immutable digest |

Create credential IDs `github-read-actions`, `github-registry-read`, and `production-kubeconfig`. The `github-registry-read` credential is a GitHub Container Registry username/read token. Configure the agent label `releasedesk-prod` and restrict the approval submitter from the placeholder `release-managers` before enabling the production job.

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
