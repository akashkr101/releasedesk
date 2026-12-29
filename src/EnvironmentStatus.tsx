import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { fetchEnvironmentStatus, type EnvironmentStatus as EnvironmentStatusData } from './environment';

function labelForStatus(status: EnvironmentStatusData['status']) {
  if (status === 'healthy') return 'Healthy';
  if (status === 'progressing') return 'Deploying';
  return 'Degraded';
}

export function EnvironmentStatus() {
  const [status, setStatus] = useState<EnvironmentStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setStatus(null);
      try {
        setStatus(await fetchEnvironmentStatus(fetch, controller.signal));
        setError('');
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Environment status could not be loaded.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    const interval = window.setInterval(() => setRefreshKey((key) => key + 1), 30000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [refreshKey]);

  return <section className="live-environment" aria-label="Live environment status">
    <div className="section-top">
      <h2>Environment status</h2>
      <button type="button" className="refresh-button" onClick={() => { setError(''); setLoading(true); setRefreshKey((key) => key + 1); }} disabled={loading} aria-label="Refresh environment status">
        <RefreshCw size={14} className={loading ? 'spinning' : undefined} /> Refresh
      </button>
    </div>
    {loading && !status && <p role="status">Loading Kubernetes deployment status...</p>}
    {error && <p role="alert" className="load-error"><AlertCircle size={16} />{error}</p>}
    {status && <div className="environment-status-grid">
      <div><span className="muted">Environment</span><strong>{status.environment}</strong></div>
      <div><span className="muted">Rollout</span><span className={`status ${status.status === 'healthy' ? 'passed' : status.status === 'progressing' ? 'running' : 'failed'}`}>{status.status === 'healthy' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}{labelForStatus(status.status)}</span></div>
      <div><span className="muted">Ready replicas</span><strong>{status.readyReplicas} / {status.desiredReplicas}</strong></div>
      <div><span className="muted">Application probe</span><strong className={status.applicationHealth === 'healthy' ? 'text-success' : 'text-danger'}>{status.applicationHealth}</strong></div>
      <div className="environment-image"><span className="muted">Frontend image</span><code>{status.image}</code></div>
    </div>}
    {status && <p className="live-note">Read-only Kubernetes Deployment status and the frontend /healthz probe. Updated {new Date().toLocaleTimeString()}.</p>}
  </section>;
}
