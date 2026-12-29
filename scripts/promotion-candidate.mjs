export function matchesPromotionCandidate(candidate, expected) {
  return typeof candidate === 'object' &&
    candidate !== null &&
    candidate.repository === expected.repository &&
    candidate.commit === expected.commit &&
    candidate.image === expected.image &&
    candidate.digest === expected.digest &&
    candidate.apiImage === expected.apiImage &&
    candidate.apiDigest === expected.apiDigest &&
    String(candidate.runId) === expected.runId &&
    candidate.testPassed === true;
}
