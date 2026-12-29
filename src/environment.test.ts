import { describe, expect, it, vi } from 'vitest';
import { fetchEnvironmentStatus } from './environment';

const status = {
  environment: 'development',
  status: 'healthy',
  applicationHealth: 'healthy',
  desiredReplicas: 2,
  readyReplicas: 2,
  updatedReplicas: 2,
  availableReplicas: 2,
  generation: 3,
  observedGeneration: 3,
  image: 'ghcr.io/owner/releasedesk@sha256:abc',
};

describe('live environment status', () => {
  it('fetches the same-origin status endpoint and parses replica readiness', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(status), { status: 200 }));
    await expect(fetchEnvironmentStatus(fetcher)).resolves.toEqual(status);
    expect(fetcher).toHaveBeenCalledWith('/api/environment', expect.objectContaining({
      headers: { Accept: 'application/json' },
    }));
  });

  it('surfaces API errors and rejects malformed status payloads', async () => {
    await expect(fetchEnvironmentStatus(vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ error: 'Kubernetes API is not configured.' }),
      { status: 503 },
    )))).rejects.toThrow('Kubernetes API is not configured.');
    await expect(fetchEnvironmentStatus(vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 200 }))))
      .rejects.toThrow('unexpected deployment response');
  });
});
