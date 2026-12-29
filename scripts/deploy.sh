#!/usr/bin/env bash
set -euo pipefail
ENVIRONMENT="${1:?Pass development, test, or production}"
case "$ENVIRONMENT" in development|test|production) ;; *) echo 'Invalid environment' >&2; exit 1 ;; esac
: "${IMAGE_REPOSITORY:?Image repository is required}"
: "${IMAGE_DIGEST:?Image digest is required}"
: "${API_IMAGE_REPOSITORY:?API image repository is required}"
: "${API_IMAGE_DIGEST:?API image digest is required}"
[[ "$IMAGE_DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]]
[[ "$API_IMAGE_DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]]
[[ "$IMAGE_REPOSITORY" =~ ^[a-z0-9.-]+(:[0-9]+)?/[a-z0-9._/-]+$ ]] || { echo 'Invalid IMAGE_REPOSITORY' >&2; exit 1; }
[[ "$API_IMAGE_REPOSITORY" =~ ^[a-z0-9.-]+(:[0-9]+)?/[a-z0-9._/-]+$ ]] || { echo 'Invalid API_IMAGE_REPOSITORY' >&2; exit 1; }
NAMESPACE="releasedesk-$ENVIRONMENT"
if [[ -n "${KUBE_CONFIG_B64:-}" ]]; then
  : "${RUNNER_TEMP:?Runner temporary directory is required}"
  umask 077
  export KUBECONFIG="$RUNNER_TEMP/releasedesk-kubeconfig"
  printf '%s' "$KUBE_CONFIG_B64" | base64 --decode > "$KUBECONFIG"
fi
: "${KUBECONFIG:?Kubernetes credential file is required}"
helm lint helm/releasedesk -f "helm/releasedesk/values-$ENVIRONMENT.yaml"
kubectl auth can-i get deployments.apps --namespace "$NAMESPACE" | grep -qx yes
kubectl auth can-i create secrets --namespace "$NAMESPACE" | grep -qx yes
DEPLOYMENT_SUCCEEDED=0
FORWARD_PID=
cleanup() {
  EXIT_CODE=$?
  if [[ -n "$FORWARD_PID" ]]; then kill "$FORWARD_PID" 2>/dev/null || true; fi
  if [[ "$EXIT_CODE" -ne 0 && "$DEPLOYMENT_SUCCEEDED" -eq 1 ]]; then
    echo 'Post-deployment verification failed; rolling back to the previous Helm revision.' >&2
    if ! helm rollback releasedesk --namespace "$NAMESPACE" --wait --timeout 5m; then
      echo 'Rollback also failed; preserve the namespace for incident investigation.' >&2
    fi
  fi
  exit "$EXIT_CODE"
}
trap cleanup EXIT
helm upgrade --install releasedesk helm/releasedesk \
  --namespace "$NAMESPACE" \
  -f "helm/releasedesk/values-$ENVIRONMENT.yaml" \
  --set-string "image.repository=$IMAGE_REPOSITORY" \
  --set-string "image.digest=$IMAGE_DIGEST" \
  --set-string "api.image.repository=$API_IMAGE_REPOSITORY" \
  --set-string "api.image.digest=$API_IMAGE_DIGEST" \
  --atomic --wait --timeout 5m --history-max 10
DEPLOYMENT_SUCCEEDED=1
kubectl rollout status deployment/releasedesk --namespace "$NAMESPACE" --timeout=120s
kubectl port-forward --namespace "$NAMESPACE" service/releasedesk 18080:80 > /tmp/releasedesk-forward.log 2>&1 &
FORWARD_PID=$!
curl --fail --retry 12 --retry-connrefused --retry-delay 2 http://127.0.0.1:18080/healthz
curl --fail http://127.0.0.1:18080/ | grep -q '<div id="root">'
curl --fail --head http://127.0.0.1:18080/ | grep -qi 'X-Content-Type-Options: nosniff'
if [[ -n "${DEPLOYMENT_SMOKE_URL:-}" ]]; then
  node scripts/deployment-smoke.mjs
fi
DEPLOYMENT_SUCCEEDED=0