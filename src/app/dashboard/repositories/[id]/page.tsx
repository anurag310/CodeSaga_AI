'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Braces, Check, ChevronRight, CircleAlert, Code2, Database, FileCode2, FileText, GitBranch, GitCommitHorizontal, Layers3, LoaderCircle, MessageSquare, Network, RefreshCw, Search, ShieldCheck, Sparkles, TerminalSquare, Unplug, Users, WandSparkles } from 'lucide-react';
import { ConnectedApiExplorer, ConnectedDatabaseExplorer } from '../../../../components/data-explorers';
import { api, ApiError, RepositoryDto } from '../../../../lib/api';
import './details.css';

type DetailResponse = {
  repository: RepositoryDto;
  summary: string;
  architecture: string;
  folderStructure: string;
  endpoints: { id: string; method: string; route: string; controller: string; description: string; parametersJson: string; responseJson: string }[];
  tables: { id: string; name: string; columnsJson: string; relationshipsJson: string }[];
};
type FileEntry = { path: string; type?: string };
type ChatMessage = { id: string; role: string; content: string; sourcesJson?: string; createdAt: string };
type Artifact = { id: string; kind: string; title: string; contentJson: string; status: string; createdAt: string };

const sections = [
  { id: 'overview', label: 'Overview', icon: Layers3 },
  { id: 'files', label: 'File explorer', icon: FileCode2 },
  { id: 'architecture', label: 'Architecture', icon: Network },
  { id: 'dependencies', label: 'Dependencies', icon: GitBranch },
  { id: 'api', label: 'API explorer', icon: Braces },
  { id: 'database', label: 'Database', icon: Database },
  { id: 'chat', label: 'AI chat', icon: MessageSquare },
  { id: 'artifacts', label: 'Tests & docs', icon: BookOpen },
] as const;
type Section = typeof sections[number]['id'];

function parseJson<T>(value: string | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function prettySize(bytes: number) {
  if (!bytes) return 'Not indexed';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

export default function RepositoryDetailsPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [section, setSection] = useState<Section>('overview');
  const [fileQuery, setFileQuery] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [showDisconnect, setShowDisconnect] = useState(false);

  const load = useCallback(async (): Promise<DetailResponse | null> => {
    if (!id) return null;
    setLoading(true); setError('');
    try { const next = await api<DetailResponse>(`/repositories/${id}`); setDetail(next); return next; }
    catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Could not load this repository.'); return null; }
    finally { setLoading(false); }
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!id || section !== 'chat') return;
    let active = true;
    api<ChatMessage[]>(`/repositories/${id}/chat?threadId=default`).then(items => { if (active) setMessages(items); }).catch(cause => { if (active) setError(cause instanceof ApiError ? cause.message : 'Could not load chat history.'); });
    return () => { active = false; };
  }, [id, section]);
  useEffect(() => {
    if (!id || section !== 'artifacts') return;
    let active = true;
    api<Artifact[]>(`/repositories/${id}/artifacts`).then(items => { if (active) setArtifacts(items); }).catch(cause => { if (active) setError(cause instanceof ApiError ? cause.message : 'Could not load repository artifacts.'); });
    return () => { active = false; };
  }, [id, section]);

  const files = useMemo(() => parseJson<FileEntry[]>(detail?.folderStructure, []).filter(item => item.path.toLowerCase().includes(fileQuery.toLowerCase())), [detail?.folderStructure, fileQuery]);
  const architecture = useMemo(() => parseJson<{ layers?: { name: string; modules?: string[] }[]; analyzedFiles?: number; endpoints?: number; tables?: number }>(detail?.architecture, {}), [detail?.architecture]);
  const repo = detail?.repository;
  const normalizedStatus = repo?.status.trim().toLowerCase() ?? '';
  const analysisFailed = normalizedStatus.includes('fail');
  const analysisComplete = !analysisFailed && (normalizedStatus === 'analyzed' || normalizedStatus === 'completed' || normalizedStatus === 'complete');

  async function reindex() {
    setWorking(true); setError(''); setNotice('');
    try {
      await api<{ summary: string; architecture: string; folderStructure: string }>(`/repositories/${id}/analyze`, { method: 'POST' });
      const refreshed = await load();
      if (!refreshed) {
        setNotice('Analysis request completed, but repository details could not be refreshed. Use Refresh to check the latest status.');
      } else if (refreshed.repository.status.trim().toLowerCase() === 'analyzed') {
        setNotice('Repository re-indexed successfully. The latest analysis is now shown.');
      } else {
        setNotice('Analysis request completed. The repository is still processing or reported a failure; check its status below.');
      }
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Repository analysis failed. Retry when the source is available.'); }
    finally { setWorking(false); }
  }

  async function sendChat(event: FormEvent) {
    event.preventDefault(); const message = chatInput.trim(); if (!message || working) return;
    setWorking(true); setError(''); setChatInput('');
    try {
      const result = await api<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>(`/repositories/${id}/chat`, { method: 'POST', body: JSON.stringify({ message, threadId: 'default' }) });
      setMessages(items => [...items, result.userMessage, result.assistantMessage]);
    } catch (cause) { setChatInput(message); setError(cause instanceof ApiError ? cause.message : 'Sage could not answer. Try again.'); }
    finally { setWorking(false); }
  }

  async function generate(kind: string) {
    setWorking(true); setError(''); setNotice('');
    try {
      await api(`/repositories/${id}/artifacts`, { method: 'POST', body: JSON.stringify({ kind }) });
      setArtifacts(await api<Artifact[]>(`/repositories/${id}/artifacts`)); setNotice(`${kind[0].toUpperCase()}${kind.slice(1)} generated and saved.`);
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Could not generate this artifact.'); }
    finally { setWorking(false); }
  }

  async function disconnect() {
    setWorking(true); setError('');
    try { await api(`/repositories/${id}`, { method: 'DELETE' }); window.location.assign('/dashboard'); }
    catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Could not disconnect this repository.'); setWorking(false); setShowDisconnect(false); }
  }

  return <main className="repo-detail-shell">
    <header className="repo-detail-topbar"><Link className="repo-detail-brand" href="/dashboard"><span><Sparkles size={16}/></span>CodeSage <i>AI</i></Link><Link className="repo-back" href="/dashboard"><ArrowLeft size={15}/> Back to workspace</Link></header>
    <div className="repo-detail-content">
      {loading ? <div className="repo-detail-loading"><LoaderCircle className="repo-spin" size={22}/> Loading repository details…</div> : error && !repo ? <section className="repo-detail-error"><CircleAlert size={22}/><h1>Repository unavailable</h1><p>{error}</p><Link className="repo-detail-button" href="/dashboard">Return to workspace</Link></section> : repo ? <>
        <div className="repo-detail-breadcrumb"><Link href="/dashboard">Workspace</Link><ChevronRight size={13}/><Link href="/dashboard">Repositories</Link><ChevronRight size={13}/><span>{repo.name}</span></div>
        <section className="repo-detail-heading">
          <div className="repo-detail-title"><div className="repo-detail-mark">{repo.name.slice(0, 1).toUpperCase()}</div><div><div className="repo-detail-eyebrow"><GitBranch size={13}/>{repo.owner} / {repo.name}</div><h1>{repo.name}</h1><p>{repo.sourceUrl || 'Uploaded project'} · {repo.language} · {repo.framework}</p></div></div>
          <div className="repo-detail-actions"><span className={`repo-state ${analysisComplete ? 'is-ready' : analysisFailed ? 'is-failed' : ''}`}><i/>{repo.status}</span><button className="repo-detail-button" onClick={load} disabled={working || loading}><RefreshCw size={14}/> Refresh</button><button className="repo-detail-button primary" onClick={reindex} disabled={working || loading}><Sparkles size={14}/>{working ? 'Analyzing…' : analysisFailed ? 'Retry analysis' : 'Re-index'}</button><button className="repo-detail-button danger" onClick={()=>setShowDisconnect(true)} disabled={working}><Unplug size={14}/> Disconnect</button></div>
        </section>
        {(error || analysisFailed) && <div className="repo-detail-alert" role="alert"><CircleAlert size={15}/><span>{error || repo.analysisError || 'The latest repository analysis failed. Check the source URL, GitHub access, or uploaded files, then retry.'}</span>{analysisFailed && <button className="repo-inline-retry" onClick={reindex} disabled={working}>{working ? 'Retrying…' : 'Retry analysis'}</button>}</div>}{notice&&<div className="repo-detail-notice" role="status"><Check size={15}/>{notice}</div>}
        <nav className="repo-detail-tabs" aria-label="Repository sections">{sections.map(item=>{const Icon=item.icon;return <button key={item.id} className={section===item.id?'selected':''} onClick={()=>setSection(item.id)}><Icon size={14}/>{item.label}</button>})}</nav>
        <div className="repo-detail-body">
          {section==='overview'&&<>
            <div className="repo-stat-grid">
              <Stat icon={FileCode2} label="Indexed files" value={analysisComplete ? Number(repo.fileCount || 0).toLocaleString() : '—'} detail={analysisComplete ? prettySize(repo.sizeBytes) : analysisFailed ? 'Unavailable: analysis failed' : 'Not indexed yet'}/>
              <Stat icon={ShieldCheck} label="Repository health" value={analysisComplete ? `${Number(repo.health || 0)}%` : '—'} detail={analysisComplete ? 'Calculated at last analysis' : 'Available after successful analysis'}/>
              <Stat icon={Braces} label="API endpoints" value={analysisComplete ? String(detail.endpoints.length) : '—'} detail={analysisComplete ? 'Discovered in source' : 'Not available yet'}/>
              <Stat icon={Database} label="Data models" value={analysisComplete ? String(detail.tables.length) : '—'} detail={analysisComplete ? 'Tables and schema records' : 'Not available yet'}/>
            </div>
            <div className="repo-overview-grid">
              <section className="repo-detail-panel"><div className="repo-panel-heading"><div><h2>Repository overview</h2><p>Metadata from your connected source</p></div><GitBranch size={17}/></div><div className="repo-meta-grid"><Meta label="Primary language" value={repo.language}/><Meta label="Framework" value={repo.framework}/><Meta label="Default branch" value={repo.branch || 'Not available'}/><Meta label="Last commit" value={repo.lastCommit || 'Not available'}/><Meta label="Contributors" value={String(repo.contributors)}/><Meta label="Last indexed" value={analysisComplete ? new Date(repo.updatedAt).toLocaleString() : 'Not indexed'}/></div></section>
              <section className="repo-detail-panel"><div className="repo-panel-heading"><div><h2>Project summary</h2><p>Generated from the latest source analysis</p></div><Sparkles size={17}/></div><p className="repo-summary-text">{detail.summary || (analysisFailed ? 'No summary is available because the latest repository analysis failed.' : 'Run repository analysis to generate a project summary.')}</p><div className="repo-summary-foot"><span><Users size={13}/>{repo.contributors} contributors</span><span><GitCommitHorizontal size={13}/>{repo.lastCommit || 'No commit metadata'}</span></div></section>
            </div>
            <section className="repo-detail-panel"><div className="repo-panel-heading"><div><h2>Architecture map</h2><p>{analysisComplete ? `${architecture.layers?.length ?? 0} detected layers · ${detail.endpoints.length} API endpoints · ${detail.tables.length} data models` : 'Available after a successful analysis'}</p></div><button className="repo-text-button" onClick={()=>setSection('architecture')}>Explore architecture <ArrowRight size={13}/></button></div>{architecture.layers?.length ? <div className="repo-layer-grid">{architecture.layers.map(layer=><div className="repo-layer" key={layer.name}><Network size={15}/><b>{layer.name}</b><span>{layer.modules?.join(' · ') || 'No modules detected'}</span></div>)}</div> : <div className="repo-detail-empty">{analysisFailed ? 'Architecture data is unavailable because the latest analysis failed. Retry analysis after resolving the source error.' : 'Analyze this repository to build its architecture map.'}</div>}</section>
          </>}
          {section==='files'&&<section className="repo-detail-panel"><div className="repo-panel-heading"><div><h2>File explorer</h2><p>{files.length} matching indexed paths</p></div><div className="repo-file-search"><Search size={14}/><input aria-label="Search indexed files" placeholder="Filter files…" value={fileQuery} onChange={e=>setFileQuery(e.target.value)}/></div></div>{files.length ? <div className="repo-file-list">{files.map(file=><div key={file.path}><FileCode2 size={14}/><code>{file.path}</code><span>{file.type || 'file'}</span></div>)}</div> : <div className="repo-detail-empty">{detail.folderStructure ? 'No indexed files match this filter.' : 'No file inventory yet. Run repository analysis to index source files.'}</div>}</section>}
          {section==='architecture'&&<section className="repo-detail-panel"><div className="repo-panel-heading"><div><h2>Architecture</h2><p>Layer information detected by the latest analysis</p></div><Network size={17}/></div>{architecture.layers?.length ? <div className="repo-layer-grid">{architecture.layers.map(layer=><div className="repo-layer-card" key={layer.name}><div><Network size={16}/><b>{layer.name}</b></div><ul>{(layer.modules ?? []).map(module=><li key={module}>{module}</li>)}</ul></div>)}</div> : <div className="repo-detail-empty">Architecture data is unavailable. Analyze the repository to generate the current source map.</div>}</section>}
          {section==='dependencies'&&<section className="repo-detail-panel"><div className="repo-panel-heading"><div><h2>Dependency graph</h2><p>Package manifests and dependency edges</p></div><GitBranch size={17}/></div><div className="repo-detail-empty">This backend currently indexes repository files, API routes, and data tables, but does not persist dependency edges yet. Re-indexing will not fabricate dependency results.</div></section>}
          {section==='api'&&<ConnectedApiExplorer repositoryId={id}/>}
          {section==='database'&&<ConnectedDatabaseExplorer repositoryId={id}/>}
          {section==='chat'&&<section className="repo-detail-panel repo-detail-chat"><div className="repo-panel-heading"><div><h2>AI chat</h2><p>Questions are grounded in this repository’s indexed source</p></div><MessageSquare size={17}/></div><div className="repo-chat-messages">{messages.length ? messages.map(message=><article className={`repo-chat-message ${message.role==='user'?'from-user':''}`} key={message.id}><b>{message.role==='user'?'You':'Sage'}</b><pre>{message.content}</pre>{message.sourcesJson&&message.sourcesJson!=='[]'&&<small>Sources: {parseJson<string[]>(message.sourcesJson,[]).join(', ')}</small>}</article>) : <div className="repo-detail-empty">No conversation yet. Ask Sage about the code or architecture.</div>}</div><form className="repo-chat-form" onSubmit={sendChat}><input aria-label="Ask Sage about this repository" placeholder="Ask a question about this codebase…" value={chatInput} onChange={e=>setChatInput(e.target.value)} disabled={working}/><button className="repo-detail-button primary" disabled={!chatInput.trim()||working}>{working?<LoaderCircle className="repo-spin" size={14}/>:<ArrowRight size={14}/>} Send</button></form></section>}
          {section==='artifacts'&&<section className="repo-detail-panel"><div className="repo-panel-heading"><div><h2>Tests & documentation</h2><p>Generate and revisit saved repository artifacts</p></div><BookOpen size={17}/></div><div className="repo-artifact-actions"><button onClick={()=>generate('tests')} disabled={working}><TerminalSquare size={15}/> Generate tests</button><button onClick={()=>generate('documentation')} disabled={working}><FileText size={15}/> Generate documentation</button><button onClick={()=>generate('refactoring')} disabled={working}><WandSparkles size={15}/> Find refactoring</button></div>{artifacts.length ? <div className="repo-artifact-list">{artifacts.map(artifact=><details key={artifact.id}><summary><span><b>{artifact.title}</b><small>{artifact.kind} · {artifact.status} · {new Date(artifact.createdAt).toLocaleString()}</small></span><ChevronRight size={15}/></summary><pre>{artifactContent(artifact.contentJson)}</pre></details>)}</div> : <div className="repo-detail-empty">No generated artifacts yet. Choose an action above to create and save one.</div>}</section>}
        </div>
      </> : null}
    </div>
    {showDisconnect&&<div className="repo-confirm-overlay" role="presentation" onMouseDown={event=>{if(event.currentTarget===event.target)setShowDisconnect(false)}}><section className="repo-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="repo-disconnect-title"><div className="repo-confirm-icon"><Unplug size={18}/></div><h2 id="repo-disconnect-title">Disconnect {repo?.name}?</h2><p>This removes the repository from your workspace. Generated history tied to it will no longer be available.</p><div><button className="repo-detail-button" onClick={()=>setShowDisconnect(false)} disabled={working}>Cancel</button><button className="repo-detail-button danger" onClick={disconnect} disabled={working}>{working?'Disconnecting…':'Disconnect repository'}</button></div></section></div>}
  </main>;
}

function Stat({ icon: Icon, label, value, detail }: { icon: typeof FileCode2; label: string; value: string; detail: string }) { return <section className="repo-stat"><div><span><Icon size={15}/></span><small>{label}</small></div><strong>{value}</strong><p>{detail}</p></section>; }
function Meta({ label, value }: { label: string; value: string }) { return <div className="repo-meta"><small>{label}</small><b>{value || 'Not available'}</b></div>; }
function artifactContent(value: string) { try { const result = JSON.parse(value) as { content?: string }; return result.content ?? JSON.stringify(JSON.parse(value), null, 2); } catch { return value; } }
