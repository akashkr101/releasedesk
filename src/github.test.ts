import { describe, expect, it, vi } from 'vitest';
import { fetchJenkinsBuilds, fetchPullRequests, fetchPublicWorkflowRuns, fetchWorkflowJobs, fetchWorkflowRuns, filterLiveRuns } from './github';

const workflowRun = {
  id: 123,
  run_number: 42,
  name: 'Frontend CI and dev-test CD',
  head_sha: 'a7c92e1abcdef',
  head_branch: 'main',
  event: 'workflow_dispatch',
  status: 'completed',
  conclusion: 'success',
  created_at: '2026-12-23T09:00:00Z',
  updated_at: '2026-12-23T09:03:42Z',
  actor: { login: 'akash' },
};

describe('public GitHub Actions data', () => {
  it('fetches public workflow runs without credentials and maps run details', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ workflow_runs: [workflowRun] }), { status: 200 }),
    );

    const runs = await fetchPublicWorkflowRuns('owner/releasedesk', fetcher);

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.github.com/repos/owner/releasedesk/actions/workflows/ci-cd.yml/runs?per_page=20',
      expect.objectContaining({
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      }),
    );
    expect(runs[0]).toMatchObject({
      id: 123,
      runNumber: 42,
      title: 'Frontend CI and dev-test CD',
      commit: 'a7c92e1',
      author: 'akash',
      branch: 'main',
      event: 'workflow dispatch',
      status: 'Passed',
      duration: '3m 42s',
      url: 'https://github.com/owner/releasedesk/actions/runs/123',
    });
  });

  it('maps in-progress and unsuccessful workflow statuses honestly', async () => {
    const runs = [
      workflowRun,
      { ...workflowRun, id: 124, status: 'in_progress', conclusion: null },
      { ...workflowRun, id: 125, conclusion: 'failure' },
      { ...workflowRun, id: 126, conclusion: 'skipped' },
      { ...workflowRun, id: 127, conclusion: 'neutral' },
      { ...workflowRun, id: 128, updated_at: '2026-12-23T09:00:05Z' },
    ];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ workflow_runs: runs }), { status: 200 }),
    );

    await expect(fetchPublicWorkflowRuns('owner/releasedesk', fetcher)).resolves.toMatchObject([
      { status: 'Passed' },
      { status: 'Running' },
      { status: 'Failed' },
      { status: 'Skipped' },
      { status: 'Skipped' },
      { duration: '5s' },
    ]);
  });

  it('uses safe labels for queued runs and tolerates missing optional values', async () => {
    const run = {
      ...workflowRun,
      name: null,
      head_branch: null,
      status: 'queued',
      conclusion: null,
      created_at: 'invalid',
      updated_at: 'invalid',
      actor: null,
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ workflow_runs: [run] }), { status: 200 }),
    );

    await expect(fetchPublicWorkflowRuns('owner/releasedesk', fetcher)).resolves.toMatchObject([
      {
        title: 'Workflow run #42',
        branch: 'unknown',
        author: 'Unknown',
        status: 'Queued',
        duration: '--',
      },
    ]);
  });

  it('rejects invalid repository names, failed API calls, and malformed responses', async () => {
    await expect(fetchPublicWorkflowRuns('owner/repo?token=secret')).rejects.toThrow('owner/repository');
    await expect(fetchPublicWorkflowRuns('owner/repo', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 404 }),
    ))).rejects.toThrow('HTTP 404');
    await expect(fetchPublicWorkflowRuns('owner/repo', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ workflow_runs: [{}] }), { status: 200 }),
    ))).rejects.toThrow('unexpected workflow-run response');
  });

  it('filters live runs by searchable metadata without changing the source list', () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ workflow_runs: [workflowRun] }), { status: 200 }),
    );

    return fetchPublicWorkflowRuns('owner/releasedesk', fetcher).then((runs) => {
      expect(filterLiveRuns(runs, ' MAIN ')).toHaveLength(1);
      expect(filterLiveRuns(runs, 'not found')).toEqual([]);
      expect(runs).toHaveLength(1);
    });
  });

  it('uses same-origin run endpoints for server mode', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ workflow_runs: [workflowRun] }), { status: 200 }),
    );
    await expect(fetchWorkflowRuns('owner/private-repo', 'server', fetcher)).resolves.toMatchObject([
      { title: 'Frontend CI and dev-test CD' },
    ]);
    expect(fetcher).toHaveBeenCalledWith('/api/runs', expect.any(Object));
  });

  it('surfaces the server rate-limit guidance without exposing upstream payloads', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      error: 'GitHub API rate limit reached; retry after 30 seconds.',
    }), { status: 429, headers: { 'retry-after': '30' } }));
    await expect(fetchWorkflowRuns('owner/private-repo', 'server', fetcher))
      .rejects.toThrow('GitHub Actions could not be loaded (HTTP 429): GitHub API rate limit reached; retry after 30 seconds.');
  });

  it('maps open, closed, and merged pull requests and rejects malformed records', async () => {
    const pulls = [
      { number: 1, title: 'Add feature', html_url: 'https://github.com/owner/repo/pull/1', updated_at: '2026-12-23T09:00:00Z', user: { login: 'alex' }, head: { ref: 'feature' }, base: { ref: 'main' }, state: 'open', merged_at: null },
      { number: 2, title: 'Fix issue', html_url: 'https://github.com/owner/repo/pull/2', updated_at: '2026-12-23T09:00:00Z', user: { login: 'sam' }, head: { ref: 'fix' }, base: { ref: 'main' }, state: 'closed', merged_at: null },
      { number: 3, title: 'Improve docs', html_url: 'https://github.com/owner/repo/pull/3', updated_at: '2026-12-23T09:00:00Z', user: { login: 'lee' }, head: { ref: 'docs' }, base: { ref: 'main' }, state: 'closed', merged_at: '2026-12-23T09:00:00Z' },
    ];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(pulls), { status: 200 }));
    await expect(fetchPullRequests('owner/repo', 'public', fetcher)).resolves.toMatchObject([
      { number: 1, status: 'Open', branch: 'feature', baseBranch: 'main' },
      { number: 2, status: 'Closed' },
      { number: 3, status: 'Merged' },
    ]);
    expect(fetcher).toHaveBeenCalledWith('https://api.github.com/repos/owner/repo/pulls?state=all&per_page=20', expect.any(Object));
    await expect(fetchPullRequests('owner/repo', 'server', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify([pulls[0]]), { status: 200 }),
    ))).resolves.toMatchObject([{ status: 'Open' }]);
    await expect(fetchPullRequests('owner/repo', 'public', vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{}', { status: 200 }),
    ))).rejects.toThrow('unexpected pull-request response');
    await expect(fetchPullRequests('owner/repo', 'public', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify([{}]), { status: 200 }),
    ))).rejects.toThrow('unexpected pull-request response');
  });

  it('maps workflow job states and validates run identifiers and payloads', async () => {
    const jobs = [
      { id: 1, name: 'Tests', status: 'completed', conclusion: 'success', started_at: '2026-12-23T09:00:00Z', html_url: 'https://github.com/owner/repo/actions/runs/123' },
      { id: 2, name: 'Deploy', status: 'in_progress', conclusion: null, started_at: null, html_url: 'https://github.com/owner/repo/actions/runs/123' },
      { id: 3, name: 'Queued', status: 'queued', conclusion: null, started_at: null, html_url: 'https://github.com/owner/repo/actions/runs/123' },
    ];
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ jobs }), { status: 200 }));
    await expect(fetchWorkflowJobs('owner/repo', 123, 'public', fetcher)).resolves.toMatchObject([
      { name: 'Tests', status: 'Completed', conclusion: 'success' },
      { name: 'Deploy', status: 'In progress', conclusion: 'pending', startedAt: '' },
      { name: 'Queued', status: 'Queued', conclusion: 'pending' },
    ]);
    await expect(fetchWorkflowJobs('owner/repo', 123, 'server', fetcher)).resolves.toHaveLength(3);
    await expect(fetchWorkflowJobs('owner/repo', 0, 'public', fetcher)).rejects.toThrow('positive integer');
    await expect(fetchWorkflowJobs('owner/repo', 123, 'public', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({}), { status: 200 }),
    ))).rejects.toThrow('unexpected workflow-job response');
    await expect(fetchWorkflowJobs('owner/repo', 123, 'public', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ jobs: [{}] }), { status: 200 }),
    ))).rejects.toThrow('unexpected workflow-job response');
  });

  it('loads Jenkins builds only through server mode and validates its response', async () => {
    const payload = {
      name: 'Production',
      url: 'https://jenkins.example.com/job/production',
      builds: [
        { number: 10, displayName: null, url: 'https://jenkins.example.com/job/production/10', result: null, building: true, timestamp: 1798016400000 },
        { number: 9, displayName: '#9', url: 'https://jenkins.example.com/job/production/9', result: 'SUCCESS', building: false, timestamp: 1798016300000 },
      ],
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(payload), { status: 200 }));
    await expect(fetchJenkinsBuilds('server', fetcher)).resolves.toMatchObject({
      name: 'Production',
      builds: [{ displayName: 'Build #10', result: 'RUNNING' }, { result: 'SUCCESS' }],
    });
    expect(fetcher).toHaveBeenCalledWith('/api/jenkins', expect.any(Object));
    await expect(fetchJenkinsBuilds('public', fetcher)).rejects.toThrow('server-side API');
    await expect(fetchJenkinsBuilds('server', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 403 }),
    ))).rejects.toThrow('HTTP 403');
    await expect(fetchJenkinsBuilds('server', vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{}', { status: 200 }),
    ))).rejects.toThrow('unexpected job response');
  });
});
