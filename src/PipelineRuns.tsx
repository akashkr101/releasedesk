import { Fragment, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, Clock3, ExternalLink, GitCommitHorizontal, RefreshCw, Search } from 'lucide-react';
import { filterReleases, releases, type Environment, type Release } from './releases';
import { fetchJenkinsBuilds, fetchPullRequests, fetchWorkflowJobs, fetchWorkflowRuns, filterLiveRuns, type JenkinsBuild, type LivePipelineRun, type PullRequest, type WorkflowJob, type GitHubApiMode } from './github';

type PipelineRunsProps = {
  repository: string;
  mode: GitHubApiMode;
  environment: Environment | 'all';
  onEnvironmentChange: (environment: Environment | 'all') => void;
  onSelect: (release: Release) => void;
};

const environments: Array<Environment | 'all'> = ['all', 'development', 'test', 'production'];

export function PipelineRuns({ repository, mode, environment, onEnvironmentChange, onSelect }: PipelineRunsProps) {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<'runs' | 'pulls'>('runs');
  const [runs, setRuns] = useState<LivePipelineRun[]>([]);
  const [loading, setLoading] = useState(Boolean(repository));
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [pullRequests, setPullRequests] = useState<PullRequest[]>([]);
  const [pullRequestsLoading, setPullRequestsLoading] = useState(false);
  const [pullRequestsError, setPullRequestsError] = useState('');
  const [loadedPullRequests, setLoadedPullRequests] = useState(false);
  const [expandedRun, setExpandedRun] = useState<number | null>(null);
  const [jobs, setJobs] = useState<WorkflowJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsError, setJobsError] = useState('');
  const [jenkinsBuilds, setJenkinsBuilds] = useState<JenkinsBuild[]>([]);
  const [jenkinsJob, setJenkinsJob] = useState('');
  const [jenkinsUrl, setJenkinsUrl] = useState('');
  const [jenkinsError, setJenkinsError] = useState('');
  const [jenkinsLoading, setJenkinsLoading] = useState(mode === 'server');

  useEffect(() => {
    if (!repository) return;

    const controller = new AbortController();
    fetchWorkflowRuns(repository, mode, fetch, controller.signal)
      .then(setRuns)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'GitHub Actions could not be loaded.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [repository, mode, refreshKey]);

  useEffect(() => {
    if (!repository || section !== 'pulls') return;
    const controller = new AbortController();
    fetchPullRequests(repository, mode, fetch, controller.signal)
      .then((result) => {
        setPullRequests(result);
        setLoadedPullRequests(true);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setPullRequestsError(cause instanceof Error ? cause.message : 'Pull requests could not be loaded.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setPullRequestsLoading(false);
      });
    return () => controller.abort();
  }, [repository, mode, section, refreshKey]);

  useEffect(() => {
    if (!repository || mode !== 'server') return;
    const controller = new AbortController();
    fetchJenkinsBuilds(mode, fetch, controller.signal)
      .then((result) => {
        setJenkinsBuilds(result.builds);
        setJenkinsJob(result.name);
        setJenkinsUrl(result.url);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setJenkinsError(cause instanceof Error ? cause.message : 'Jenkins could not be loaded.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setJenkinsLoading(false);
      });
    return () => controller.abort();
  }, [repository, mode]);

  useEffect(() => {
    if (!expandedRun) return;
    const controller = new AbortController();
    fetchWorkflowJobs(repository, expandedRun, mode, fetch, controller.signal)
      .then(setJobs)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setJobsError(cause instanceof Error ? cause.message : 'Workflow checks could not be loaded.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setJobsLoading(false);
      });
    return () => controller.abort();
  }, [repository, mode, expandedRun]);

  const visibleReleases = filterReleases(releases, environment, query);
  const visibleRuns = filterLiveRuns(runs, query);
  const visiblePullRequests = pullRequests.filter((pullRequest) =>
    `${pullRequest.number} ${pullRequest.title} ${pullRequest.author} ${pullRequest.branch} ${pullRequest.baseBranch} ${pullRequest.status}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );

  function selectSection(next: 'runs' | 'pulls') {
    setSection(next);
    if (next === 'pulls' && !loadedPullRequests) {
      setPullRequestsLoading(true);
      setPullRequestsError('');
    }
  }

  function toggleJobs(runId: number) {
    setExpandedRun((current) => current === runId ? null : runId);
    if (expandedRun !== runId) {
      setJobs([]);
      setJobsError('');
      setJobsLoading(true);
    }
  }

  return <section className="release-section">
    <div className="section-top">
      <h2>Recent pipeline runs <span className="subtle-count">{repository ? visibleRuns.length : visibleReleases.length}</span></h2>
      <label className="search"><Search size={16} /><input aria-label="Search pipeline runs" placeholder="Search runs..." value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    </div>
    {repository ? <>
      <div className="live-source">
        <span><span className="online-dot" />{mode === 'server' ? 'Server-side integrations' : 'Public GitHub Actions'}</span>
        <span>{repository} · <a href={`https://github.com/${repository}/actions`} target="_blank" rel="noreferrer">View all runs <ExternalLink size={13} /></a></span>
        <button type="button" className="refresh-button" onClick={() => { setError(''); setPullRequestsError(''); setLoading(true); setPullRequestsLoading(section === 'pulls'); setRefreshKey((key) => key + 1); }} disabled={loading || pullRequestsLoading} aria-label="Refresh pipeline runs">
          <RefreshCw size={14} className={loading ? 'spinning' : undefined} /> Refresh
        </button>
      </div>
      <p className="live-note">{mode === 'server' ? 'Read-only data is fetched by the server. Protect this dashboard with your organization’s SSO before enabling private credentials.' : 'Workflow runs and pull requests are public and read-only. Environment filters are unavailable because GitHub does not associate these workflow runs with a deployed environment.'}</p>
      <div className="filters data-tabs" role="tablist" aria-label="GitHub data">
        <button type="button" role="tab" aria-selected={section === 'runs'} className={section === 'runs' ? 'selected' : ''} onClick={() => selectSection('runs')}>Workflow runs</button>
        <button type="button" role="tab" aria-selected={section === 'pulls'} className={section === 'pulls' ? 'selected' : ''} onClick={() => selectSection('pulls')}>Pull requests</button>
      </div>
      {section === 'runs' && error && <div className="load-error" role="alert"><AlertCircle size={16} />{error}</div>}
      {section === 'runs' && loading && <div className="empty" role="status" aria-live="polite">Loading GitHub Actions runs...</div>}
      {section === 'runs' && !loading && !error && <div className="table-scroll"><table>
        <caption className="sr-only">Recent live GitHub Actions runs</caption>
        <thead><tr><th scope="col">Workflow / commit</th><th scope="col">Branch / trigger</th><th scope="col">Status</th><th scope="col">Duration</th><th scope="col">Started</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead>
        <tbody>{visibleRuns.map((run) => <Fragment key={run.id}><tr>
          <td><a className="run-title" href={run.url} target="_blank" rel="noreferrer">{run.title}</a><div className="run-meta">#{run.runNumber} <GitCommitHorizontal size={12} /> <code>{run.commit}</code> <span>{run.author}</span></div></td>
          <td><span>{run.branch}</span><div className="run-meta">{run.event}</div></td>
          <td><span className={`status ${run.status === 'Passed' ? 'passed' : run.status === 'Failed' ? 'failed' : run.status === 'Running' ? 'running' : run.status === 'Queued' ? 'queued' : 'skipped'}`}>
            {run.status === 'Passed' ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}{run.status}
          </span></td>
          <td className="mono">{run.duration}</td>
          <td className="muted"><time dateTime={run.startedAt}>{new Date(run.startedAt).toLocaleString()}</time></td>
          <td className="run-actions"><button type="button" className="check-button" aria-expanded={expandedRun === run.id} onClick={() => toggleJobs(run.id)}>Checks</button><a className="icon-button" href={run.url} target="_blank" rel="noreferrer" aria-label={`Open GitHub run ${run.runNumber}`} title={`Open GitHub run ${run.runNumber}`}><ChevronRight size={18} /></a></td>
        </tr>{expandedRun === run.id && <tr key={`${run.id}-jobs`}><td colSpan={6} className="jobs-cell">
          {jobsLoading && <p role="status">Loading workflow checks...</p>}
          {jobsError && <p role="alert" className="jobs-error">{jobsError}</p>}
          {!jobsLoading && !jobsError && jobs.length === 0 && <p>No workflow jobs were returned for this run.</p>}
          {!jobsLoading && !jobsError && jobs.length > 0 && <ul className="jobs-list">{jobs.map((job) => <li key={job.id}>
            <span>{job.name}</span><span className={`job-result ${job.conclusion}`}>{job.status}{job.status === 'Completed' ? ` · ${job.conclusion}` : ''}</span>
            <a href={job.url} target="_blank" rel="noreferrer" aria-label={`Open ${job.name} check`}><ExternalLink size={13} /></a>
          </li>)}</ul>}
        </td></tr>}</Fragment>)}</tbody>
      </table>{!visibleRuns.length && <div className="empty" role="status">No GitHub Actions runs match your search.</div>}</div>}
      {section === 'pulls' && pullRequestsLoading && <div className="empty" role="status">Loading pull requests...</div>}
      {section === 'pulls' && pullRequestsError && <div className="load-error" role="alert"><AlertCircle size={16} />{pullRequestsError}</div>}
      {section === 'pulls' && !pullRequestsLoading && !pullRequestsError && <div className="table-scroll"><table>
        <caption className="sr-only">Recent live GitHub pull requests</caption>
        <thead><tr><th scope="col">Pull request</th><th scope="col">Branches</th><th scope="col">Status</th><th scope="col">Author</th><th scope="col">Updated</th></tr></thead>
        <tbody>{visiblePullRequests.map((pullRequest) => <tr key={pullRequest.number}>
          <td><a className="run-title" href={pullRequest.url} target="_blank" rel="noreferrer">{pullRequest.title}</a><div className="run-meta">#{pullRequest.number}</div></td>
          <td><code>{pullRequest.branch}</code><div className="run-meta">into {pullRequest.baseBranch}</div></td>
          <td><span className={`status ${pullRequest.status === 'Merged' ? 'passed' : pullRequest.status === 'Open' ? 'running' : 'muted'}`}>{pullRequest.status}</span></td>
          <td>{pullRequest.author}</td>
          <td className="muted"><time dateTime={pullRequest.updatedAt}>{new Date(pullRequest.updatedAt).toLocaleString()}</time></td>
        </tr>)}</tbody>
      </table>{!visiblePullRequests.length && <div className="empty" role="status">No pull requests match your search.</div>}</div>}
      {mode === 'server' && <section className="jenkins-summary" aria-label="Jenkins status">
        <div><h3>Recent production promotions</h3><p>{jenkinsLoading ? 'Loading Jenkins...' : jenkinsError ? jenkinsError : jenkinsJob}</p></div>
        {!jenkinsLoading && jenkinsUrl && <a className="text-link" href={jenkinsUrl} target="_blank" rel="noreferrer">Open job <ExternalLink size={13} /></a>}
        {!jenkinsLoading && !jenkinsError && jenkinsBuilds.length > 0 && <ol className="jenkins-history" aria-label="Recent Jenkins production builds">
          {jenkinsBuilds.map((build) => <li key={build.number}>
            <a href={build.url} target="_blank" rel="noreferrer" aria-label={`Open Jenkins build #${build.number}`}>#{build.number} {build.displayName} <ExternalLink size={12} /></a>
            <time dateTime={build.timestamp}>{new Date(build.timestamp).toLocaleString()}</time>
            <span className={`status ${build.result === 'SUCCESS' ? 'passed' : build.building ? 'running' : build.result === 'UNKNOWN' ? 'muted' : 'failed'}`}>{build.result}</span>
          </li>)}
        </ol>}
      </section>}
    </> : <>
      <div className="filters" role="group" aria-label="Filter environment">{environments.map((name) => <button key={name} className={environment === name ? 'selected' : ''} aria-pressed={environment === name} onClick={() => onEnvironmentChange(name)}>{name === 'all' ? 'All environments' : name === 'development' ? 'Development' : name === 'test' ? 'Test' : 'Production'}</button>)}</div>
      <div className="table-scroll"><table>
        <caption className="sr-only">Recent pipeline runs</caption>
        <thead><tr><th scope="col">Pipeline / commit</th><th scope="col">Environment</th><th scope="col">Status</th><th scope="col">Duration</th><th scope="col">Started</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead>
        <tbody>{visibleReleases.map((release) => <tr key={release.id}>
          <td><button className="run-title" onClick={() => onSelect(release)}>{release.title}</button><div className="run-meta">#{release.id} <GitCommitHorizontal size={12} /> {release.commit} <span>{release.author}</span></div></td>
          <td><span className={`env-tag ${release.environment}`}>{release.environment}</span></td>
          <td><span className={`status ${release.status === 'Passed' ? 'passed' : release.status === 'Running' ? 'running' : 'approval'}`}>{release.status === 'Passed' ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}{release.status}</span></td>
          <td className="mono">{release.duration}</td>
          <td className="muted">{release.time}</td>
          <td><button className="icon-button" aria-label={`View run ${release.id}`} title={`View run ${release.id}`} onClick={() => onSelect(release)}><ChevronRight size={18} /></button></td>
        </tr>)}</tbody>
      </table>{!visibleReleases.length && <div className="empty" role="status">No pipeline runs match your filters.</div>}</div>
    </>}
  </section>;
}
