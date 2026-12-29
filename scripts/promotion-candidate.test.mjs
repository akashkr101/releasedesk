import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesPromotionCandidate } from './promotion-candidate.mjs';

const expected = {
  repository: 'owner/releasedesk',
  commit: 'abc123',
  image: 'ghcr.io/owner/releasedesk',
  digest: `sha256:${'a'.repeat(64)}`,
  apiImage: 'ghcr.io/owner/releasedesk-api',
  apiDigest: `sha256:${'b'.repeat(64)}`,
  runId: '42',
};

const candidate = {
  ...expected,
  runId: 42,
  testPassed: true,
};

test('accepts a candidate matching the successful run and both image digests', () => {
  assert.equal(matchesPromotionCandidate(candidate, expected), true);
});

test('rejects a frontend or API digest that differs from the approved input', () => {
  assert.equal(matchesPromotionCandidate({ ...candidate, digest: `sha256:${'c'.repeat(64)}` }, expected), false);
  assert.equal(matchesPromotionCandidate({ ...candidate, apiDigest: `sha256:${'c'.repeat(64)}` }, expected), false);
});

test('rejects mismatched run metadata, failed tests, and malformed candidates', () => {
  assert.equal(matchesPromotionCandidate({ ...candidate, runId: 41 }, expected), false);
  assert.equal(matchesPromotionCandidate({ ...candidate, testPassed: false }, expected), false);
  assert.equal(matchesPromotionCandidate(null, expected), false);
});
