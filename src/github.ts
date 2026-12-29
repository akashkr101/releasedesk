export type LivePipelineRun = {
  id: number;
  runNumber: number;
  title: string;
  commit: string;
  author: string;
  branch: string;
  event: string;
  status: 'Passed' | 'Failed' | 'Running' | 'Queued' | 'Skipped';
  duration: string;
  startedAt: string;
  url: string;
};

export type GitHubApiMode = 'public' | 'server';

export type PullRequest = {
  number: number;
  title: string;
  author: string;
  branch: string;
  baseBranch: string;
  status: 'Open' | 'Closed' | 'Merged';
  updatedAt: string;
  url: string;
};

export type WorkflowJob = {
  id: number;
  name: string;
  status: string;
  conclusion: string;
  startedAt: string;
  url: string;
};

export type JenkinsBuild = {
  number: number;
  displayName: string;
  result: string;
  building: boolean;
  timestamp: string;
  url: string;
};

type GitHubRun = {
  id: number;
  run_number: number;
  name: string | null;
  head_sha: string;
  head_branch: string | null;
  event: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  actor: { login: string } | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseRepository(repository: string): { owner: string; name: string } {
  const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(repository);
  if (!match) throw new Error('Enter a public GitHub repository as owner/repository.');
  return { owner: match[1]!, name: match[2]! };
}

function parseRun(value: unknown): GitHubRun {
  if (!isRecord(value) ||
      typeof value.id !== 'number' ||
      typeof value.run_number !== 'number' ||
      typeof value.head_sha !== 'string' ||
      typeof value.event !== 'string' ||
      typeof value.status !== 'string' ||
      typeof value.created_at !== 'string' ||
      typeof value.updated_at !== 'string' ||
      !(value.name === null || typeof value.name === 'string') ||
      !(value.head_branch === null || typeof value.head_branch === 'string') ||
      !(value.conclusion === null || typeof value.conclusion === 'string') ||
      !(value.actor === null || (isRecord(value.actor) && typeof value.actor.login === 'string'))) {
    throw new Error('GitHub returned an unexpected workflow-run response.');
  }

  return value as GitHubRun;
}

function statusOf(run: GitHubRun): LivePipelineRun['status'] {
  if (run.status !== 'completed') {
    return run.status === 'in_progress' ? 'Running' : 'Queued';
  }
  if (run.conclusion === 'success') return 'Passed';
  if (run.conclusion === 'skipped' || run.conclusion === 'neutral') return 'Skipped';
  return 'Failed';
}

function formatDuration(startedAt: string, updatedAt: string, isRunning: boolean): string {
  const start = Date.parse(startedAt);
  const end = isRunning ? Date.now() : Date.parse(updatedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '--';

  const totalSeconds = Math.floor((end - start) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

async function requestJson(url: string, fetcher: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  const response = await fetcher(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    let detail = '';
    try {
      const payload: unknown = await response.json();
      if (isRecord(payload) && typeof payload.error === 'string') detail = `: ${payload.error}`;
    } catch {
      detail = '';
    }
    throw new Error(`GitHub Actions could not be loaded (HTTP ${response.status})${detail || '.'}`);
  }
  return response.json();
}

function githubUrl(repository: string, path: string): string {
  const { owner, name } = parseRepository(repository);
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${path}`;
}

function liveUrl(mode: GitHubApiMode, publicUrl: string, serverPath: string): string {
  return mode === 'server' ? serverPath : publicUrl;
}

export async function fetchPublicWorkflowRuns(
  repository: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<LivePipelineRun[]> {
  return fetchWorkflowRuns(repository, 'public', fetcher, signal);
}

export async function fetchWorkflowRuns(
  repository: string,
  mode: GitHubApiMode,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<LivePipelineRun[]> {
  const { owner, name } = parseRepository(repository);
  const publicUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/actions/workflows/ci-cd.yml/runs?per_page=20`;
  const payload = await requestJson(
    liveUrl(mode, publicUrl, '/api/runs'),
    fetcher,
    signal,
  );
  if (!isRecord(payload) || !Array.isArray(payload.workflow_runs)) {
    throw new Error('GitHub returned an unexpected workflow-run response.');
  }

  return payload.workflow_runs.map((item) => {
    const run = parseRun(item);
    const isRunning = run.status !== 'completed';
    const author = isRecord(run.actor) ? run.actor.login : 'Unknown';
    return {
      id: run.id,
      runNumber: run.run_number,
      title: run.name || `Workflow run #${run.run_number}`,
      commit: run.head_sha.slice(0, 7),
      author,
      branch: run.head_branch || 'unknown',
      event: run.event.replaceAll('_', ' '),
      status: statusOf(run),
      duration: formatDuration(run.created_at, run.updated_at, isRunning),
      startedAt: run.created_at,
      url: `https://github.com/${owner}/${name}/actions/runs/${run.id}`,
    };
  });
}

export async function fetchPullRequests(
  repository: string,
  mode: GitHubApiMode = 'public',
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<PullRequest[]> {
  const payload = await requestJson(
    liveUrl(mode, githubUrl(repository, 'pulls?state=all&per_page=20'), '/api/pulls'),
    fetcher,
    signal,
  );
  if (!Array.isArray(payload)) throw new Error('GitHub returned an unexpected pull-request response.');

  return payload.map((item): PullRequest => {
    if (!isRecord(item) ||
        typeof item.number !== 'number' ||
        typeof item.title !== 'string' ||
        typeof item.html_url !== 'string' ||
        typeof item.updated_at !== 'string' ||
        !isRecord(item.user) ||
        typeof item.user.login !== 'string' ||
        !isRecord(item.head) ||
        typeof item.head.ref !== 'string' ||
        !isRecord(item.base) ||
        typeof item.base.ref !== 'string' ||
        !(item.state === 'open' || item.state === 'closed') ||
        !(item.merged_at === null || typeof item.merged_at === 'string')) {
      throw new Error('GitHub returned an unexpected pull-request response.');
    }
    return {
      number: item.number,
      title: item.title,
      author: item.user.login,
      branch: item.head.ref,
      baseBranch: item.base.ref,
      status: item.merged_at ? 'Merged' : item.state === 'open' ? 'Open' : 'Closed',
      updatedAt: item.updated_at,
      url: item.html_url,
    };
  });
}

export async function fetchWorkflowJobs(
  repository: string,
  runId: number,
  mode: GitHubApiMode = 'public',
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<WorkflowJob[]> {
  if (!Number.isSafeInteger(runId) || runId <= 0) throw new Error('Workflow run ID must be a positive integer.');
  const payload = await requestJson(
    liveUrl(mode, githubUrl(repository, `actions/runs/${runId}/jobs?per_page=100`), `/api/runs/${runId}/jobs`),
    fetcher,
    signal,
  );
  if (!isRecord(payload) || !Array.isArray(payload.jobs)) {
    throw new Error('GitHub returned an unexpected workflow-job response.');
  }
  return payload.jobs.map((item): WorkflowJob => {
    if (!isRecord(item) ||
        typeof item.id !== 'number' ||
        typeof item.name !== 'string' ||
        typeof item.status !== 'string' ||
        !(item.conclusion === null || typeof item.conclusion === 'string') ||
        !(item.started_at === null || typeof item.started_at === 'string') ||
        typeof item.html_url !== 'string') {
      throw new Error('GitHub returned an unexpected workflow-job response.');
    }
    return {
      id: item.id,
      name: item.name,
      status: item.status === 'completed' ? 'Completed' : item.status === 'in_progress' ? 'In progress' : 'Queued',
      conclusion: item.conclusion || (item.status === 'completed' ? 'unknown' : 'pending'),
      startedAt: item.started_at || '',
      url: item.html_url,
    };
  });
}

export async function fetchJenkinsBuilds(
  mode: GitHubApiMode,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<{ name: string; url: string; builds: JenkinsBuild[] }> {
  if (mode !== 'server') throw new Error('Jenkins integration requires the server-side API.');
  const response = await fetcher('/api/jenkins', {
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    let detail = '';
    try {
      const error: unknown = await response.json();
      if (isRecord(error) && typeof error.error === 'string') detail = `: ${error.error}`;
    } catch {
      detail = '';
    }
    throw new Error(`Jenkins could not be loaded (HTTP ${response.status})${detail || '.'}`);
  }
  const payload: unknown = await response.json();
  if (!isRecord(payload) ||
      typeof payload.name !== 'string' ||
      typeof payload.url !== 'string' ||
      !Array.isArray(payload.builds)) {
    throw new Error('Jenkins returned an unexpected job response.');
  }
  const builds = payload.builds.map((item): JenkinsBuild => {
    if (!isRecord(item) ||
        typeof item.number !== 'number' ||
        typeof item.url !== 'string' ||
        !(item.displayName === null || typeof item.displayName === 'string') ||
        !(item.result === null || typeof item.result === 'string') ||
        typeof item.building !== 'boolean' ||
        typeof item.timestamp !== 'number') {
      throw new Error('Jenkins returned an unexpected build response.');
    }
    return {
      number: item.number,
      displayName: item.displayName || `Build #${item.number}`,
      result: item.building ? 'RUNNING' : item.result || 'UNKNOWN',
      building: item.building,
      timestamp: new Date(item.timestamp).toISOString(),
      url: item.url,
    };
  });
  return { name: payload.name, url: payload.url, builds };
}

export function filterLiveRuns(runs: LivePipelineRun[], query: string): LivePipelineRun[] {
  const search = query.trim().toLowerCase();
  if (!search) return runs;
  return runs.filter((run) =>
    `${run.title} ${run.commit} ${run.author} ${run.branch} ${run.event} ${run.id} ${run.runNumber} ${run.status}`
      .toLowerCase()
      .includes(search),
  );
}
