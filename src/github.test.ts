import { describe, expect, it, vi } from 'vitest';
import { fetchPublicWorkflowRuns, filterLiveRuns } from './github';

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
});
