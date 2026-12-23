import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronRight, Clock3, ExternalLink, GitCommitHorizontal, RefreshCw, Search } from 'lucide-react';
import { filterReleases, releases, type Environment, type Release } from './releases';
import { fetchPublicWorkflowRuns, filterLiveRuns, type LivePipelineRun } from './github';

type PipelineRunsProps = {
  repository: string;
  environment: Environment | 'all';
  onEnvironmentChange: (environment: Environment | 'all') => void;
  onSelect: (release: Release) => void;
};

const environments: Array<Environment | 'all'> = ['all', 'development', 'test', 'production'];

export function PipelineRuns({ repository, environment, onEnvironmentChange, onSelect }: PipelineRunsProps) {
  const [query, setQuery] = useState('');
  const [runs, setRuns] = useState<LivePipelineRun[]>([]);
  const [loading, setLoading] = useState(Boolean(repository));
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!repository) return;

    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetchPublicWorkflowRuns(repository, fetch, controller.signal)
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
  }, [repository, refreshKey]);

  const visibleReleases = filterReleases(releases, environment, query);
  const visibleRuns = filterLiveRuns(runs, query);

  return <section className="release-section">
    <div className="section-top">
      <h2>Recent pipeline runs <span className="subtle-count">{repository ? visibleRuns.length : visibleReleases.length}</span></h2>
      <label className="search"><Search size={16} /><input aria-label="Search pipeline runs" placeholder="Search runs..." value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    </div>
    {repository ? <>
      <div className="live-source">
        <span><span className="online-dot" /> Public GitHub Actions</span>
        <span>{repository} · <a href={`https://github.com/${repository}/actions`} target="_blank" rel="noreferrer">View all runs <ExternalLink size={13} /></a></span>
        <button type="button" className="refresh-button" onClick={() => setRefreshKey((key) => key + 1)} disabled={loading} aria-label="Refresh pipeline runs">
          <RefreshCw size={14} className={loading ? 'spinning' : undefined} /> Refresh
        </button>
      </div>
      <p className="live-note">Workflow runs are read-only and public. Environment filters are not shown because GitHub workflow runs do not identify a single deployed environment.</p>
      {error && <div className="load-error" role="alert"><AlertCircle size={16} />{error}</div>}
      {loading && <div className="empty" role="status" aria-live="polite">Loading GitHub Actions runs...</div>}
      {!loading && !error && <div className="table-scroll"><table>
        <caption className="sr-only">Recent live GitHub Actions runs</caption>
        <thead><tr><th scope="col">Workflow / commit</th><th scope="col">Branch / trigger</th><th scope="col">Status</th><th scope="col">Duration</th><th scope="col">Started</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead>
        <tbody>{visibleRuns.map((run) => <tr key={run.id}>
          <td><a className="run-title" href={run.url} target="_blank" rel="noreferrer">{run.title}</a><div className="run-meta">#{run.runNumber} <GitCommitHorizontal size={12} /> <code>{run.commit}</code> <span>{run.author}</span></div></td>
          <td><span>{run.branch}</span><div className="run-meta">{run.event}</div></td>
          <td><span className={`status ${run.status === 'Passed' ? 'passed' : run.status === 'Failed' ? 'failed' : run.status === 'Running' ? 'running' : run.status === 'Queued' ? 'queued' : 'skipped'}`}>
            {run.status === 'Passed' ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}{run.status}
          </span></td>
          <td className="mono">{run.duration}</td>
          <td className="muted"><time dateTime={run.startedAt}>{new Date(run.startedAt).toLocaleString()}</time></td>
          <td><a className="icon-button" href={run.url} target="_blank" rel="noreferrer" aria-label={`Open GitHub run ${run.runNumber}`} title={`Open GitHub run ${run.runNumber}`}><ChevronRight size={18} /></a></td>
        </tr>)}</tbody>
      </table>{!visibleRuns.length && <div className="empty" role="status">No GitHub Actions runs match your search.</div>}</div>}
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
