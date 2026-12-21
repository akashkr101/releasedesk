import { writeFileSync } from 'node:fs';

const { GH_REPO, GH_RUN_ID, GH_TOKEN, IMAGE_REPOSITORY, IMAGE_DIGEST } = process.env;
if (!/^[\w.-]+\/[\w.-]+$/.test(GH_REPO ?? '') || !/^\d+$/.test(GH_RUN_ID ?? '') || !/^sha256:[a-f0-9]{64}$/.test(IMAGE_DIGEST ?? '') || !GH_TOKEN) {
  throw new Error('Invalid promotion parameters or missing GitHub credential');
}
const headers = { Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
async function api(path) {
  const response = await fetch(`https://api.github.com/repos/${GH_REPO}/${path}`, { headers });
  if (!response.ok) throw new Error(`GitHub API failed: ${response.status}`);
  return response;
}
const run = await (await api(`actions/runs/${GH_RUN_ID}`)).json();
if (run.conclusion !== 'success' || run.head_branch !== 'main' || run.event === 'pull_request' || run.path !== '.github/workflows/ci-cd.yml') {
  throw new Error('Only a successful main delivery workflow may be promoted');
}
const artifactList = await (await api(`actions/runs/${GH_RUN_ID}/artifacts?per_page=100`)).json();
const artifact = artifactList.artifacts.find((item) => item.name === 'production-candidate' && !item.expired);
if (!artifact) throw new Error('Missing or expired tested promotion candidate');
const zipResponse = await api(`actions/artifacts/${artifact.id}/zip`);
writeFileSync('candidate.zip', Buffer.from(await zipResponse.arrayBuffer()));
const { execFileSync } = await import('node:child_process');
const candidate = JSON.parse(execFileSync('unzip', ['-p', 'candidate.zip', 'promotion.json'], { encoding: 'utf8' }));
if (candidate.repository !== GH_REPO || candidate.commit !== run.head_sha || candidate.image !== IMAGE_REPOSITORY || candidate.digest !== IMAGE_DIGEST || String(candidate.runId) !== GH_RUN_ID || candidate.testPassed !== true) {
  throw new Error('Promotion candidate does not match the successful workflow and requested digest');
}
writeFileSync('verified-promotion.json', JSON.stringify(candidate, null, 2));
console.log(`Verified tested artifact ${IMAGE_REPOSITORY}@${IMAGE_DIGEST}`);