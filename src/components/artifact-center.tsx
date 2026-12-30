'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownToLine, ArrowRight, BookOpen, Check, Clipboard, Copy, FileCode2, FileText, GitCommitHorizontal, RefreshCw, Search, Sparkles, TerminalSquare, WandSparkles } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { artifactCodeFilename, extractArtifactCodeBlocks } from '../lib/artifact-content';
import { RepositorySelector } from './common/repository-selector';
import './artifact-center.css';

type Kind = 'tests' | 'refactoring' | 'documentation' | 'pr-review';
type Artifact = { id: string; repositoryId: string; kind: Kind; title: string; contentJson: string; status: string; createdAt: string };
type Choice = { label: string; description: string };
const metadata: Record<Kind, { title: string; eyebrow: string; description: string; icon: typeof BookOpen; choices: Choice[]; workflow: string[]; emptyTitle: string; emptyText: string }> = {
  tests: { title: 'Test workbench', eyebrow: 'TEST DESIGN', description: 'Create a reviewable test draft based on the selected repository and the source files Sage can find.', icon: TerminalSquare, choices: [
    { label: 'Unit test plan', description: 'Isolated cases for important functions, boundaries, and failure paths.' },
    { label: 'Integration test plan', description: 'Service and API interactions, fixtures, and setup requirements.' },
    { label: 'Mock data plan', description: 'Deterministic fixtures for the repository’s domain and edge cases.' },
    { label: 'Missing test cases', description: 'Risk-focused gaps, prioritized by impact and likelihood.' },
  ], workflow: ['Choose a test goal', 'Review the source-backed draft', 'Copy it into your test suite and run it'], emptyTitle: 'Start with a test goal', emptyText: 'Choose a draft type above. Sage will show relevant source paths so your team can verify each recommendation.' },
  refactoring: { title: 'Refactoring workbench', eyebrow: 'CODE QUALITY', description: 'Turn maintainability risks into small, evidence-backed changes your team can review.', icon: WandSparkles, choices: [
    { label: 'Review code smells', description: 'Prioritized findings with impact, evidence, and a safe next step.' },
    { label: 'Find duplicated code', description: 'Likely repetition and opportunities to share behavior safely.' },
    { label: 'Find large methods', description: 'Complex methods to split, with a suggested extraction sequence.' },
    { label: 'Find dependency cycles', description: 'Coupling risks and practical ways to break the dependency direction.' },
  ], workflow: ['Choose a code-quality lens', 'Inspect evidence and the proposed change', 'Apply and validate the change in your branch'], emptyTitle: 'Make the next change safer', emptyText: 'Generate a focused review. Suggestions are drafts and should be checked against the surrounding code and tests.' },
  documentation: { title: 'Documentation studio', eyebrow: 'TEAM KNOWLEDGE', description: 'Create useful project docs from repository context, then copy, download, or print the reviewed draft.', icon: BookOpen, choices: [
    { label: 'README', description: 'Project purpose, setup, common commands, and where to go next.' },
    { label: 'Architecture documentation', description: 'System boundaries, major components, and important data flows.' },
    { label: 'API documentation', description: 'Discovered API surface, request behavior, and integration notes.' },
    { label: 'Onboarding guide', description: 'A first-day path for engineers joining this codebase.' },
    { label: 'Deployment guide', description: 'Environment, build, release, and operational checks to confirm.' },
  ], workflow: ['Select the document your team needs', 'Review and edit the generated Markdown', 'Download Markdown or print to PDF'], emptyTitle: 'Give the team a clearer starting point', emptyText: 'Generate a practical first draft, review it for environment-specific details, and export it for your project docs.' },
  'pr-review': { title: 'Pull request review', eyebrow: 'PR REVIEWS', description: 'Review a unified diff for actionable risks and suggested changes.', icon: GitCommitHorizontal, choices: [], workflow: ['Upload a unified diff', 'Review findings', 'Share the changes with your team'], emptyTitle: 'Review a pull request', emptyText: 'Upload a diff to create a review.' },
};

function readArtifact(item: Artifact) {
  try {
    const parsed = JSON.parse(item.contentJson) as { content?: string; summary?: string; coverage?: number | null; sourcePaths?: string[] };
    return { content: parsed.content ?? parsed.summary ?? item.contentJson, coverage: parsed.coverage ?? null, sourcePaths: parsed.sourcePaths ?? [] };
  } catch { return { content: item.contentJson, coverage: null, sourcePaths: [] as string[] }; }
}

function downloadText(filename: string, text: string, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
}

export function ArtifactCenter({ kind, repositoryId, onReview, onCreated }: { kind: Kind; repositoryId: string; onReview: () => void; onCreated?: () => Promise<void> }) {
  const config = metadata[kind]; const Icon = config.icon;
  const [activeRepositoryId, setActiveRepositoryId] = useState(repositoryId);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [items, setItems] = useState<Artifact[]>([]); const [loading, setLoading] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [choice, setChoice] = useState(config.choices[0]?.label ?? ''); const [filter, setFilter] = useState(''); const [selectedId, setSelectedId] = useState(''); const [editing, setEditing] = useState(false); const [draft, setDraft] = useState('');
  const selectedChoice = config.choices.find(option => option.label === choice) ?? config.choices[0];
  useEffect(() => { setActiveRepositoryId(repositoryId); }, [repositoryId]);
  useEffect(() => {
    let active = true;
    api<{ integrations?: { ai?: string } }>('/health').then(result => { if (active) setAiConfigured(result.integrations?.ai === 'configured'); }).catch(() => { if (active) setAiConfigured(false); });
    return () => { active = false; };
  }, []);
  const visibleItems = useMemo(() => items.filter(item => `${item.title} ${item.status}`.toLowerCase().includes(filter.toLowerCase())), [items, filter]);
  const selectedItem = visibleItems.find(item => item.id === selectedId) ?? visibleItems[0] ?? null;
  const selectedContent = selectedItem ? readArtifact(selectedItem) : null;
  const codeBlocks = selectedContent ? extractArtifactCodeBlocks(selectedContent.content) : [];
  const measuredCoverage = items.map(item => readArtifact(item).coverage).find(value => value !== null) ?? null;
  useEffect(() => { setDraft(selectedContent?.content ?? ''); setEditing(false); }, [selectedItem?.id]);

  async function refresh() {
    if (!activeRepositoryId) { setItems([]); return; }
    setLoading(true); setError('');
    try {
      const rows = await api<Artifact[]>(`/repositories/${activeRepositoryId}/artifacts?kind=${kind}`);
      setItems(rows); setSelectedId(current => rows.some(row => row.id === current) ? current : rows[0]?.id ?? '');
    } catch (exception) { setError(exception instanceof ApiError ? exception.message : 'Could not load saved work.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, [activeRepositoryId, kind]);

  async function generate() {
    if (kind === 'pr-review') { onReview(); return; }
    if (!activeRepositoryId || busy || !selectedChoice) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await api<Artifact>(`/repositories/${activeRepositoryId}/artifacts`, { method: 'POST', body: JSON.stringify({ kind, title: selectedChoice.label, options: selectedChoice.label }) });
      const rows = await api<Artifact[]>(`/repositories/${activeRepositoryId}/artifacts?kind=${kind}`);
      setItems(rows); setSelectedId(result.id); setNotice('Draft generated and saved to this repository.'); await onCreated?.();
    } catch (exception) { setError(exception instanceof Error ? exception.message : 'Generation failed.'); }
    finally { setBusy(false); }
  }
  async function copySelected() {
    if (!selectedItem || !selectedContent) return;
    try { await navigator.clipboard.writeText(editing ? draft : selectedContent.content); setNotice('Draft copied to clipboard.'); }
    catch { setError('Clipboard access is unavailable. Use Download Markdown instead.'); }
  }
  async function copyCode(code: string) {
    try { await navigator.clipboard.writeText(code); setNotice('Code copied to clipboard.'); }
    catch { setError('Clipboard access is unavailable. Select and copy the code from the preview.'); }
  }
  function downloadCode(code: string, index: number, language: string, hint: string) {
    downloadText(artifactCodeFilename(language, index, hint), code, 'text/plain');
    setNotice('Generated code downloaded locally. Review it before adding it to your project.');
  }
  function exportSelected() {
    if (!selectedItem || !selectedContent) return;
    const filename = `${selectedItem.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'codesage-draft'}.md`;
    downloadText(filename, `# ${selectedItem.title}\n\nGenerated ${new Date(selectedItem.createdAt).toLocaleString()} for this repository. Review before sharing.\n\n${editing ? draft : selectedContent.content}`);
    setNotice('Markdown draft downloaded.');
  }
  async function saveEdit() {
    if (!selectedItem || !draft.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const updated = await api<Artifact>(`/repositories/${activeRepositoryId}/artifacts/${selectedItem.id}`, { method: 'PUT', body: JSON.stringify({ content: draft }) });
      setItems(current => current.map(item => item.id === updated.id ? updated : item)); setEditing(false); setNotice('Your changes were saved to this repository.');
    } catch (exception) { setError(exception instanceof Error ? exception.message : 'Could not save your draft.'); }
    finally { setBusy(false); }
  }

  return <div className={`artifact-workbench artifact-${kind}`}>
    <section className="artifact-hero panel">
      <div className="artifact-hero-copy"><div className={`artifact-icon ${kind}`}><Icon size={19}/></div><div><div className="eyebrow">{config.eyebrow}</div><h2>{config.title}</h2><p>{config.description}</p></div></div>
      <div className="artifact-hero-meta"><RepositorySelector value={activeRepositoryId} onChange={setActiveRepositoryId} label="Choose repository for this workbench"/>{kind==='pr-review'&&<button className="button button-primary" onClick={onReview}><FileText size={14}/>Upload a PR diff<ArrowRight size={14}/></button>}<span className={activeRepositoryId ? 'artifact-repo-state ready' : 'artifact-repo-state'}><i/>{activeRepositoryId ? 'Repository selected' : 'Select a repository'}</span><span className="artifact-saved-state">{items.length} saved {kind === 'tests' ? 'drafts' : kind === 'documentation' ? 'documents' : 'reviews'}</span>{kind==='tests'&&<span className="artifact-coverage-state">{measuredCoverage===null?'Coverage not measured':`Measured coverage · ${measuredCoverage}%`}</span>}</div>
    </section>

    <div className="artifact-workflow panel"><div className="artifact-section-heading"><div><span className="eyebrow">A CLEAR REVIEW LOOP</span><h3>From repository context to useful work</h3></div><span className="artifact-context-tag"><Sparkles size={13}/> Source-aware drafts</span></div><div className="artifact-workflow-steps">{config.workflow.map((step, index) => <div key={step}><span>{String(index + 1).padStart(2, '0')}</span><p>{step}</p>{index < config.workflow.length - 1 && <ArrowRight size={14}/>}</div>)}</div></div>

    {kind !== 'pr-review' && <div className="artifact-builder panel"><div className="artifact-section-heading"><div><span className="eyebrow">CREATE A DRAFT</span><h3>{kind === 'tests' ? 'What should we help test?' : kind === 'refactoring' ? 'Where should Sage look first?' : 'What does your team need to document?'}</h3></div><span className={`artifact-ai-badge ${aiConfigured === false ? 'local' : ''}`}><Sparkles size={12}/>{aiConfigured === null ? 'Checking AI' : aiConfigured ? 'AI connected' : 'Local source mode'}</span></div>
      <div className="artifact-choice-grid">{config.choices.map((option, index) => <button type="button" key={option.label} className={`artifact-choice ${choice === option.label ? 'selected' : ''}`} onClick={() => setChoice(option.label)} aria-pressed={choice === option.label}><span className="artifact-choice-index">0{index + 1}</span><span><b>{option.label}</b><small>{option.description}</small></span><span className="artifact-choice-check"><Check size={13}/></span></button>)}</div>
      <div className="artifact-builder-footer"><div><b>{selectedChoice?.label}</b><span>{selectedChoice?.description}</span></div><button className="button button-primary" disabled={busy || !activeRepositoryId} onClick={() => void generate()}>{busy?<><RefreshCw size={14} className="artifact-spin"/>Generating draft…</>:<><Sparkles size={14}/>Generate draft<ArrowRight size={14}/></>}</button></div>
      {!activeRepositoryId&&<p className="artifact-inline-hint"><AlertTriangle size={13}/> Connect or select a repository before generating. Your draft will be saved with its repository.</p>}
    </div>}

    {aiConfigured === false && kind !== 'pr-review' && <div className="artifact-message artifact-local-mode" role="status"><Sparkles size={14}/><span>Model AI is not configured. Drafts use indexed repository facts. Add AI__Provider and its matching AI key to the backend environment for model-generated documentation and analysis.</span></div>}
    {error&&<div className="artifact-message error" role="alert"><AlertTriangle size={14}/><span>{error}</span><button onClick={()=>void refresh()}>Try again</button></div>}{notice&&<div className="artifact-message success" role="status"><Check size={14}/>{notice}</div>}

    <div className="artifact-results-grid">
      <section className="artifact-results panel"><div className="artifact-section-heading"><div><span className="eyebrow">SAVED TO THIS REPOSITORY</span><h3>Your work <span className="artifact-count">{items.length}</span></h3></div><button className="button button-quiet" disabled={loading||!repositoryId} onClick={()=>void refresh()}><RefreshCw size={13} className={loading?'artifact-spin':''}/>Refresh</button></div>
        {items.length > 0 && <label className="artifact-filter"><Search size={14}/><input aria-label="Filter saved drafts" value={filter} onChange={event=>setFilter(event.target.value)} placeholder="Filter saved work"/>{filter&&<button onClick={()=>setFilter('')} aria-label="Clear filter">×</button>}</label>}
        {loading&&<div className="artifact-loading"><span/><span/><span/><p>Loading saved work…</p></div>}
        {!loading&&!activeRepositoryId&&<div className="artifact-empty"><div className="artifact-empty-icon"><Icon size={19}/></div><b>Choose a repository to get started</b><p>These drafts are grounded in one codebase and kept with that repository, so your team can find them later.</p></div>}
        {!loading&&activeRepositoryId&&items.length===0&&<div className="artifact-empty"><div className="artifact-empty-icon"><Icon size={19}/></div><b>{config.emptyTitle}</b><p>{config.emptyText}</p></div>}
        {!loading&&repositoryId&&items.length>0&&visibleItems.length===0&&<div className="artifact-empty compact"><b>No matching saved work</b><p>Try another search term.</p></div>}
        {!loading&&visibleItems.map(item=>{const content=readArtifact(item); return <button key={item.id} className={`artifact-result ${selectedItem?.id===item.id?'active':''}`} onClick={()=>setSelectedId(item.id)}><span className="artifact-result-icon">{kind==='tests'?<FileCode2 size={15}/>:kind==='documentation'?<BookOpen size={15}/>:<WandSparkles size={15}/>}</span><span className="artifact-result-text"><b>{item.title}</b><small>{new Date(item.createdAt).toLocaleDateString()} · {item.status}{content.sourcePaths.length?` · ${content.sourcePaths.length} source files`:''}</small></span><ArrowRight size={14}/></button>})}
      </section>

      <section className="artifact-preview panel" aria-live="polite">{selectedItem&&selectedContent?<><div className="artifact-preview-header"><div><span className="eyebrow">DRAFT PREVIEW</span><h3>{selectedItem.title}</h3><p>Created {new Date(selectedItem.createdAt).toLocaleString()}</p></div><span className="artifact-status">{selectedItem.status}</span></div><div className="artifact-preview-actions">{editing?<><button className="button button-primary" disabled={busy||!draft.trim()} onClick={()=>void saveEdit()}>{busy?<><RefreshCw size={13} className="artifact-spin"/>Saving…</>:<><Check size={13}/>Save changes</>}</button><button className="button button-secondary" disabled={busy} onClick={()=>{setDraft(selectedContent.content);setEditing(false)}}>Cancel</button></>:<button className="button button-secondary" onClick={()=>setEditing(true)}><FileText size={13}/>Edit draft</button>}<button className="button button-secondary" onClick={()=>void copySelected()}><Clipboard size={13}/>Copy</button><button className="button button-secondary" onClick={exportSelected}><ArrowDownToLine size={13}/>Download Markdown</button>{kind==='documentation'&&<button className="button button-secondary" onClick={()=>window.print()}><FileText size={13}/>Print / Save PDF</button>}</div>{editing?<textarea className="artifact-content-editor" aria-label="Edit saved draft" value={draft} onChange={event=>setDraft(event.target.value)} maxLength={200000}/>:<pre className="artifact-content">{selectedContent.content}</pre>}{(kind==='tests'||kind==='refactoring')&&codeBlocks.length>0&&<section className="artifact-code-review" aria-label="Generated code examples"><div className="artifact-code-heading"><b>{kind==='tests'?'Generated test examples':'Proposed refactoring examples'}</b><span>{kind==='tests'?'Download and run locally':'Review carefully before applying'}</span></div>{codeBlocks.map((block,index)=><article className="artifact-code-block" key={`${index}-${block.language}`}><header><span>{block.hint||block.language||`Code example ${index+1}`}</span><div><button type="button" onClick={()=>void copyCode(block.code)}><Copy size={12}/>Copy code</button><button type="button" onClick={()=>downloadCode(block.code,index,block.language,block.hint)}><ArrowDownToLine size={12}/>Download file</button></div></header><pre><code>{block.code}</code></pre></article>)}</section>}{selectedContent.sourcePaths.length>0&&<div className="artifact-sources"><b>Source files used</b><div>{selectedContent.sourcePaths.map(path=><code key={path}>{path}</code>)}</div></div>}<p className="artifact-review-note"><AlertTriangle size={13}/>{kind==='tests'?'Generated examples are downloaded to your computer; they are not installed or executed in the connected repository. Review imports and framework assumptions, then run your project test command.':kind==='refactoring'?'Suggestions are review-only and are not applied to repository files. Check business behavior and tests before making changes.':'AI-generated drafts can be incomplete. Review against the current code and run your project checks before applying.'}</p></>:<div className="artifact-empty artifact-preview-empty"><div className="artifact-empty-icon"><FileText size={19}/></div><b>{activeRepositoryId?'Your draft preview will appear here':'No repository context yet'}</b><p>{activeRepositoryId?'Choose a draft type and generate your first result.':'Choose a repository first, then create and review source-aware work.'}</p>{measuredCoverage!==null&&kind==='tests'&&<span>Reported coverage: {measuredCoverage}%</span>}</div>}</section>
    </div>
  </div>;
}
