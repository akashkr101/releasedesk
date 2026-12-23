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
    string(name: 'GH_RUN_ID', defaultValue: '', description: 'Successful main GitHub Actions delivery run ID')
    string(name: 'IMAGE_DIGEST', defaultValue: '', description: 'Tested image digest: sha256:<64 lowercase hex characters>')
  }
  environment {
    GH_REPO = "${params.GH_REPO}"
    IMAGE_REPOSITORY = "${params.IMAGE_REPOSITORY}"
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
            trivy image --exit-code 1 --severity HIGH,CRITICAL "$IMAGE_REPOSITORY@$IMAGE_DIGEST"
          '''
        }
      }
    }
    stage('Production approval') {
      steps {
        input message: "Deploy tested ${params.IMAGE_DIGEST} to production?", submitter: 'release-managers', submitterParameter: 'APPROVED_BY'
      }
    }
    stage('Deploy production') {
      steps {
        withCredentials([file(credentialsId: 'production-kubeconfig', variable: 'KUBECONFIG')]) {
          withEnv(["RELEASE_APPROVER=${params.APPROVED_BY}"]) {
            sh '''
              node --input-type=module -e 'import fs from "node:fs"; const path="verified-promotion.json"; const evidence=JSON.parse(fs.readFileSync(path,"utf8")); evidence.approvedBy=process.env.RELEASE_APPROVER; evidence.jenkinsBuild=process.env.BUILD_URL; evidence.approvedAt=new Date().toISOString(); fs.writeFileSync(path, JSON.stringify(evidence, null, 2));'
              bash scripts/deploy.sh production
            '''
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