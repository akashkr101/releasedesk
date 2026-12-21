import React from 'react';
import ReactDOM from 'react-dom/client';
import { useEffect, useState } from 'react';
import { Activity, ArrowRight, Box, Check, CheckCircle2, ChevronRight, Clock3, ExternalLink, GitBranch, GitCommitHorizontal, Layers3, LayoutDashboard, Rocket, Search, ShieldCheck, Workflow, X } from 'lucide-react';
import { filterReleases, releases, type Environment, type Release } from './releases';
import './styles.css';

const tools = [
  { name: 'GitHub Actions', role: 'Development & test', icon: Workflow },
  { name: 'Jenkins', role: 'Production delivery', icon: Rocket },
  { name: 'Docker Hub', role: 'Container registry', icon: Box },
  { name: 'SonarQube + Trivy', role: 'Quality & security', icon: ShieldCheck },
  { name: 'Kubernetes', role: 'Application runtime', icon: Layers3 },
  { name: 'Prometheus + Grafana', role: 'Metrics & dashboards', icon: Activity },
];
const stages = ['Commit', 'Build & test', 'Scan', 'Publish', 'Dev & test', 'Production'];

function App() {
  const [view, setView] = useState('Overview');
  const [environment, setEnvironment] = useState<Environment | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Release | null>(null);
  const [notice, setNotice] = useState(false);
  const visibleReleases = filterReleases(releases, environment, query);

  useEffect(() => {
    document.title = `ReleaseDesk | ${view === 'Overview' ? 'Delivery overview' : view}`;
  }, [view]);

  return <><a className="skip-link" href="#main-content">Skip to main content</a><div className="shell">
    <aside className="sidebar">
      <a className="brand" href="/" aria-label="ReleaseDesk home"><img src="/favicon.svg" alt="" /><span>ReleaseDesk<span className="brand-sub">DELIVERY WORKSPACE</span></span></a>
      <div className="workspace"><span className="workspace-avatar">AC</span><div>Acme engineering<small>Frontend platform</small></div><ChevronRight size={16} /></div>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">{[{ name: 'Overview', icon: LayoutDashboard }, { name: 'Pipelines', icon: Workflow }, { name: 'Environments', icon: Layers3 }, { name: 'Toolchain', icon: Box }].map(({ name, icon: Icon }) => <button key={name} className={view === name ? 'nav-item active' : 'nav-item'} aria-current={view === name ? 'page' : undefined} onClick={() => setView(name)}><Icon size={18} />{name}{name === 'Pipelines' && <span className="count">4</span>}</button>)}</nav>
      <div className="sidebar-footer"><span className="online-dot" /> Sample workspace<small>Not connected to live infrastructure</small><a href="https://docs.github.com/en/actions" target="_blank" rel="noreferrer">GitHub Actions docs <ExternalLink size={13} /></a></div>
    </aside>
    <div className="main-area">
      <header className="topbar"><div>Workspace <ChevronRight size={14} /> <strong>{view}</strong></div><div><span className="demo-badge">Sample data</span><span className="avatar">AM</span></div></header>
      <main id="main-content">
        <div className="page-heading"><div><div className="eyebrow">FRONTEND PLATFORM</div><h1>{view === 'Overview' ? 'Delivery overview' : view}</h1><p>{view === 'Overview' ? 'Watch changes move from a commit to a live website.' : view === 'Pipelines' ? 'Every change, every gate, one delivery path.' : view === 'Environments' ? 'One artifact. Three destinations.' : 'The services behind your delivery path.'}</p></div><button className="primary-button" onClick={() => setNotice(true)}><GitBranch size={16} /> Repository details <ArrowRight size={16} /></button></div>
        {(view === 'Overview' || view === 'Environments') && <section className="environment-grid" aria-label="Environments">{(['development', 'test', 'production'] as const).map((name, index) => <button key={name} className="environment" onClick={() => { setEnvironment(name); setView('Pipelines'); }}><div className="env-top"><span className={`env-icon env-${index}`}><Layers3 size={18} /></span><span className="healthy"><span className="online-dot" />{index === 2 ? 'Stable' : 'Healthy'}</span></div><h2>{name === 'development' ? 'Development' : name === 'test' ? 'Test environment' : 'Production'}</h2><div className="env-version">{index === 2 ? 'v1.3.9' : 'v1.4.0'} <span>{index === 2 ? '2de781f' : 'a7c92e1'}</span></div><div className="env-bottom"><span>{index === 2 ? 'Jenkins' : 'GitHub Actions'}</span><ArrowRight size={16} /></div></button>)}</section>}
        {(view === 'Overview' || view === 'Pipelines') && <>
          <section className="delivery-path"><div className="section-top"><h2>Release path</h2><span><ShieldCheck size={14} /> Quality gates enabled</span></div><div className="stages">{stages.map((name, index) => <div className="stage" key={name}><div className={index === 5 ? 'stage-symbol pending' : 'stage-symbol'}>{index === 5 ? <Clock3 size={18} /> : <Check size={18} />}</div><strong>{name}</strong><small>{['GitHub', 'Vitest + Playwright', 'SonarQube + Trivy', 'Docker Hub', 'GitHub Actions', 'Jenkins approval'][index]}</small></div>)}</div><div className="path-footer"><GitCommitHorizontal size={16} /><code>a7c92e1</code><span>Improve deployment visibility</span><span className="awaiting">Awaiting production approval</span></div></section>
          <section className="release-section"><div className="section-top"><h2>Recent pipeline runs <span className="subtle-count">{visibleReleases.length}</span></h2><label className="search"><Search size={16} /><input aria-label="Search pipeline runs" placeholder="Search runs..." value={query} onChange={(event) => setQuery(event.target.value)} /></label></div><div className="filters" role="group" aria-label="Filter environment">{(['all', 'development', 'test', 'production'] as const).map((name) => <button key={name} className={environment === name ? 'selected' : ''} aria-pressed={environment === name} onClick={() => setEnvironment(name)}>{name === 'all' ? 'All environments' : name === 'development' ? 'Development' : name === 'test' ? 'Test' : 'Production'}</button>)}</div><div className="table-scroll"><table><caption className="sr-only">Recent pipeline runs</caption><thead><tr><th scope="col">Pipeline / commit</th><th scope="col">Environment</th><th scope="col">Status</th><th scope="col">Duration</th><th scope="col">Started</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead><tbody>{visibleReleases.map((release) => <tr key={release.id}><td><button className="run-title" onClick={() => setSelected(release)}>{release.title}</button><div className="run-meta">#{release.id} <GitCommitHorizontal size={12} /> {release.commit} <span>{release.author}</span></div></td><td><span className={`env-tag ${release.environment}`}>{release.environment}</span></td><td><span className={`status ${release.status === 'Passed' ? 'passed' : release.status === 'Running' ? 'running' : 'approval'}`}>{release.status === 'Passed' ? <CheckCircle2 size={14} /> : <Clock3 size={14} />}{release.status}</span></td><td className="mono">{release.duration}</td><td className="muted">{release.time}</td><td><button className="icon-button" aria-label={`View run ${release.id}`} title={`View run ${release.id}`} onClick={() => setSelected(release)}><ChevronRight size={18} /></button></td></tr>)}</tbody></table>{!visibleReleases.length && <div className="empty" role="status">No pipeline runs match your filters.</div>}</div></section>
        </>}
        {(view === 'Overview' || view === 'Toolchain') && <section className="toolchain"><div className="section-top"><h2>Connected toolchain</h2><span className="muted">Reference architecture</span></div><div className="tools">{tools.map(({ name, role, icon: Icon }) => <div className="tool" key={name}><Icon size={20} /><div><strong>{name}</strong><small>{role}</small></div></div>)}</div></section>}
        <footer className="page-footer"><span>ReleaseDesk / frontend delivery</span><span>Build once. Promote by digest.</span></footer>
      </main>
    </div>
    {(selected || notice) && <dialog className="modal-backdrop" aria-labelledby="dialog-title" ref={(node) => { if (node && !node.open) node.showModal(); }} onCancel={() => { setSelected(null); setNotice(false); }} onClick={(event) => { if (event.target === event.currentTarget) { setSelected(null); setNotice(false); } }}><section className="modal"><button className="icon-button modal-close" aria-label="Close dialog" autoFocus onClick={() => { setSelected(null); setNotice(false); }}><X size={20} /></button><div className="eyebrow">{selected ? 'SAMPLE PIPELINE' : 'PROJECT'}</div><h2 id="dialog-title">{selected ? `Run #${selected.id}` : 'ReleaseDesk repository'}</h2>{selected ? <><p>{selected.title}</p><dl><dt>Commit</dt><dd>{selected.commit}</dd><dt>Environment</dt><dd>{selected.environment}</dd><dt>Orchestrator</dt><dd>{selected.environment === 'production' ? 'Jenkins' : 'GitHub Actions'}</dd><dt>Status</dt><dd>{selected.status}</dd></dl><p className="muted">This is sample release data, not an active deployment.</p></> : <><p>React + TypeScript frontend with GitHub Actions, Jenkins, Helm, and container security gates.</p><p className="muted">The setup procedure and screenshots are included in the project SOP under docs.</p><a className="text-link" href="https://github.com/new" target="_blank" rel="noreferrer">Create your GitHub repository <ExternalLink size={14} /></a></>}</section></dialog>}
    </div></>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);