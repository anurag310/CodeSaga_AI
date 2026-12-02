'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, GitCommitHorizontal, RefreshCw, Sparkles, TerminalSquare, WandSparkles } from 'lucide-react';
import { api, ApiError } from '../lib/api';

type Kind = 'tests' | 'refactoring' | 'documentation' | 'pr-review';
type Artifact = { id: string; repositoryId: string; kind: Kind; title: string; contentJson: string; status: string; createdAt: string };
const metadata: Record<Kind, { title: string; eyebrow: string; description: string; icon: typeof BookOpen; choices: string[] }> = {
  tests: { title: 'Test generation', eyebrow: 'TEST ARTIFACTS', description: 'Create test plans from the indexed repository context.', icon: TerminalSquare, choices: ['Unit test plan', 'Integration test plan', 'Mock data plan', 'Missing test cases'] },
  refactoring: { title: 'Refactoring center', eyebrow: 'SAVED FINDINGS', description: 'Generate code quality findings and safe refactoring suggestions.', icon: WandSparkles, choices: ['Review code smells', 'Find duplicated code', 'Find large methods', 'Find dependency cycles'] },
  documentation: { title: 'Documentation', eyebrow: 'DOCUMENTATION ARTIFACTS', description: 'Generate repository documentation grounded in available analysis.', icon: BookOpen, choices: ['README', 'Architecture documentation', 'API documentation', 'Onboarding guide'] },
  'pr-review': { title: 'Pull request review', eyebrow: 'PR REVIEWS', description: 'Review a unified diff for actionable risks and suggested changes.', icon: GitCommitHorizontal, choices: ['Upload a PR diff'] },
};

export function ArtifactCenter({ kind, repositoryId, onReview, onCreated }: { kind: Kind; repositoryId: string; onReview: () => void; onCreated?: () => Promise<void> }) {
  const config = metadata[kind]; const Icon = config.icon;
  const [items, setItems] = useState<Artifact[]>([]); const [loading, setLoading] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [choice, setChoice] = useState(config.choices[0]);
  async function refresh() {
    if (!repositoryId) { setItems([]); return; }
    setLoading(true); setError('');
    try { setItems(await api<Artifact[]>(`/repositories/${repositoryId}/artifacts?kind=${kind}`)); }
    catch (exception) { setError(exception instanceof ApiError ? exception.message : 'Could not load saved artifacts.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, [repositoryId, kind]);
  async function generate() {
    if (kind === 'pr-review') { onReview(); return; }
    if (!repositoryId || busy) return;
    setBusy(true); setError('');
    try {
      await api(`/repositories/${repositoryId}/artifacts`, { method: 'POST', body: JSON.stringify({ kind, title: choice, options: choice }) });
      await refresh(); await onCreated?.();
    } catch (exception) { setError(exception instanceof Error ? exception.message : 'Generation failed.'); }
    finally { setBusy(false); }
  }
  return <><div className="feature-summary panel"><div className={`feature-icon ${kind==='pr-review'?'pr':kind}`}><Icon size={20}/></div><div><div className="eyebrow">{config.eyebrow}</div><h2>{config.title}</h2><small className="artifact-context">{repositoryId ? 'Current repository' : 'No repository selected'}</small></div><button className="button button-primary" disabled={busy||(!repositoryId&&kind!=='pr-review')} onClick={() => void generate()}>{busy?'Generating…':config.choices.length>1?<><Sparkles size={14}/>Generate</>:'Upload a PR diff'} <ArrowRight size={14}/></button></div>
    <section className="panel artifact-list"><div className="panel-heading"><div><h3>Saved results <span className="heading-count">{items.length}</span></h3><p>{config.description}</p></div><button className="button button-quiet" disabled={loading||!repositoryId} onClick={() => void refresh()}><RefreshCw size={13}/> Refresh</button></div>
      {kind!=='pr-review'&&<label className="artifact-choice-label">GENERATE<select className="form-input" value={choice} onChange={event=>setChoice(event.target.value)}>{config.choices.map(option=><option key={option}>{option}</option>)}</select></label>}
      {error&&<div className="inline-error" role="alert">{error}</div>}{loading&&<div className="empty-state">Loading saved results…</div>}
      {!loading&&!repositoryId&&<div className="empty-state"><Icon size={20}/><b>Select a repository first</b><span>Choose a repository in the repository list, then come back to this workspace view.</span></div>}
      {!loading&&repositoryId&&items.length===0&&<div className="empty-state"><Icon size={20}/><b>No saved results yet</b><span>{kind==='pr-review'?'Upload a unified diff to create the first review.':'Generate an artifact to save it with this repository.'}</span></div>}
      {!loading&&items.map(item=><ArtifactRow key={item.id} item={item}/>)}
    </section>
  </>;
}

function ArtifactRow({ item }: { item: Artifact }) {
  let content = item.contentJson;
  try { const parsed = JSON.parse(item.contentJson) as { content?: string; summary?: string; coverage?: number | null }; content = parsed.content ?? parsed.summary ?? item.contentJson; if (parsed.coverage != null) content += `\n\nMeasured coverage: ${parsed.coverage}%`; }
  catch { /* Keep the stored content visible as text. */ }
  return <details className="artifact-row"><summary><span><b>{item.title}</b><small>{new Date(item.createdAt).toLocaleString()} · {item.status}</small></span><ArrowRight size={14}/></summary><pre>{content}</pre></details>;
}
