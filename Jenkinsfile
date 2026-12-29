pipeline {
  agent { label 'releasedesk-prod' }
  options {
    disableConcurrentBuilds()
    disableRestartFromStage()
    skipDefaultCheckout()
    timestamps()
    timeout(time: 45, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '30'))
  }
  parameters {
    string(name: 'GH_REPO', defaultValue: 'akashkr101/releasedesk', description: 'GitHub owner/repository')
    string(name: 'IMAGE_REPOSITORY', defaultValue: 'ghcr.io/akashkr101/releasedesk', description: 'GitHub Container Registry repository')
    string(name: 'API_IMAGE_REPOSITORY', defaultValue: 'ghcr.io/akashkr101/releasedesk-api', description: 'Read-only integration API image repository')
    string(name: 'GH_RUN_ID', defaultValue: '', description: 'Successful main GitHub Actions delivery run ID')
    string(name: 'IMAGE_DIGEST', defaultValue: '', description: 'Tested image digest: sha256:<64 lowercase hex characters>')
    string(name: 'API_IMAGE_DIGEST', defaultValue: '', description: 'Tested API image digest: sha256:<64 lowercase hex characters>')
  }
  environment {
    GH_REPO = "${params.GH_REPO}"
    IMAGE_REPOSITORY = "${params.IMAGE_REPOSITORY}"
    API_IMAGE_REPOSITORY = "${params.API_IMAGE_REPOSITORY}"
    API_IMAGE_DIGEST = "${params.API_IMAGE_DIGEST}"
  }
  stages {
    stage('Checkout trusted pipeline') {
      steps { checkout scm }
    }
    stage('Verify tested promotion candidate') {
      steps {
        withCredentials([string(credentialsId: 'github-read-actions', variable: 'GH_TOKEN')]) {
          sh 'node scripts/verify-promotion.mjs'
        }
      }
    }
    stage('Verify image signature and rescan') {
      steps {
        withCredentials([usernamePassword(credentialsId: 'github-registry-read', usernameVariable: 'REGISTRY_USER', passwordVariable: 'REGISTRY_TOKEN')]) {
          sh '''
            set -eu
            export DOCKER_CONFIG="$(mktemp -d)"
            trap 'rm -rf "$DOCKER_CONFIG"' EXIT
            printf '%s' "$REGISTRY_TOKEN" | docker login --username "$REGISTRY_USER" --password-stdin ghcr.io
            cosign verify --certificate-identity "https://github.com/$GH_REPO/.github/workflows/ci-cd.yml@refs/heads/main" \
              --certificate-oidc-issuer https://token.actions.githubusercontent.com "$IMAGE_REPOSITORY@$IMAGE_DIGEST"
            cosign verify --certificate-identity "https://github.com/$GH_REPO/.github/workflows/ci-cd.yml@refs/heads/main" \
              --certificate-oidc-issuer https://token.actions.githubusercontent.com "$API_IMAGE_REPOSITORY@$API_IMAGE_DIGEST"
            trivy image --exit-code 1 --severity HIGH,CRITICAL "$IMAGE_REPOSITORY@$IMAGE_DIGEST"
            trivy image --exit-code 1 --severity HIGH,CRITICAL "$API_IMAGE_REPOSITORY@$API_IMAGE_DIGEST"
          '''
        }
      }
    }
    stage('Production approval') {
      steps {
        script {
          def decision = input(
            message: "Deploy tested frontend ${params.IMAGE_DIGEST} and API ${params.API_IMAGE_DIGEST} to production?",
            submitter: 'release-managers',
            submitterParameter: 'APPROVED_BY'
          )
          def approver = decision instanceof Map ? decision.get('APPROVED_BY') : decision
          if (!(approver instanceof String) || approver.trim().isEmpty()) {
            error('Production approval did not return an approver identity.')
          }
          env.RELEASE_APPROVER = approver
        }
      }
    }
    stage('Deploy production') {
      steps {
        withCredentials([file(credentialsId: 'production-kubeconfig', variable: 'KUBECONFIG')]) {
          withEnv(["RELEASE_APPROVER=${env.RELEASE_APPROVER}"]) {
            script {
              def deployProduction = {
                sh '''
                  node --input-type=module -e 'import fs from "node:fs"; const path="verified-promotion.json"; const evidence=JSON.parse(fs.readFileSync(path,"utf8")); evidence.approvedBy=process.env.RELEASE_APPROVER; evidence.jenkinsBuild=process.env.BUILD_URL; evidence.approvedAt=new Date().toISOString(); fs.writeFileSync(path, JSON.stringify(evidence, null, 2));'
                  bash scripts/deploy.sh production
                '''
              }
              if (env.PROD_EXTERNAL_SMOKE_URL?.trim()) {
                withCredentials([string(credentialsId: 'production-smoke-token', variable: 'DEPLOYMENT_SMOKE_BEARER_TOKEN')]) {
                  withEnv(["DEPLOYMENT_SMOKE_URL=${env.PROD_EXTERNAL_SMOKE_URL}"]) {
                    deployProduction()
                  }
                }
              } else {
                withEnv(['DEPLOYMENT_SMOKE_URL=']) {
                  deployProduction()
                }
              }
            }
          }
        }
      }
    }
  }
  post {
    always {
      archiveArtifacts artifacts: 'verified-promotion.json', allowEmptyArchive: true
      deleteDir()
    }
    success { echo 'Production deployment and smoke checks passed. Review Grafana and the external production URL.' }
    failure { echo 'Promotion blocked or deployment failed. Helm --atomic handles upgrade failures; post-deploy verification attempts an automatic rollback. Review the archived candidate and rollback status before retrying.' }
  }
}