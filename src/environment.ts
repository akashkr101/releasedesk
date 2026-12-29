export type EnvironmentStatus = {
  environment: string;
  status: 'healthy' | 'progressing' | 'degraded';
  applicationHealth: 'healthy' | 'unhealthy';
  desiredReplicas: number;
  readyReplicas: number;
  updatedReplicas: number;
  availableReplicas: number;
  generation: number;
  observedGeneration: number;
  image: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function fetchEnvironmentStatus(fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<EnvironmentStatus> {
  const response = await fetcher('/api/environment', {
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Environment status service returned invalid JSON.');
  }
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === 'string'
      ? payload.error
      : `Environment status could not be loaded (HTTP ${response.status}).`;
    throw new Error(message);
  }
  if (!isRecord(payload) ||
      typeof payload.environment !== 'string' ||
      !(payload.status === 'healthy' || payload.status === 'progressing' || payload.status === 'degraded') ||
      !(payload.applicationHealth === 'healthy' || payload.applicationHealth === 'unhealthy') ||
      !Number.isInteger(payload.desiredReplicas) ||
      !Number.isInteger(payload.readyReplicas) ||
      !Number.isInteger(payload.updatedReplicas) ||
      !Number.isInteger(payload.availableReplicas) ||
      !Number.isInteger(payload.generation) ||
      !Number.isInteger(payload.observedGeneration) ||
      typeof payload.image !== 'string') {
    throw new Error('Environment status service returned an unexpected deployment response.');
  }
  return payload as EnvironmentStatus;
}
