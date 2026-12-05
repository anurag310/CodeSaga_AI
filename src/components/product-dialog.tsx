'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, GitBranch, Github, LockKeyhole, Sparkles, Upload, Users, X } from 'lucide-react';
import { api, ApiError, beginGitHubConnect, RepositoryDto } from '../lib/api';

type Props = { type: string; close: () => void; analyze: (id?: string) => Promise<void>; repositoryCreated: (id: string) => Promise<void>; onComplete: (message: string) => void; repositoryId?: string };
export function ProductDialog({ type, close, analyze, repositoryCreated, onComplete, repositoryId }: Props) {
  const [url, setUrl] = useState(''); const [name, setName] = useState(''); const [file, setFile] = useState<File | null>(null);
  const [inviteEmail, setInviteEmail] = useState(''); const [role, setRole] = useState('Developer'); const [diff, setDiff] = useState<File | null>(null);
  const [githubConnected, setGithubConnected] = useState(false); const [githubRepos, setGithubRepos] = useState<{id:string;name:string;fullName:string;url:string;isPrivate:boolean;language:string|null}[]>([]); const [githubRepoSearch, setGithubRepoSearch] = useState(''); const [selectedGithubRepo, setSelectedGithubRepo] = useState(''); const [githubNextPage, setGithubNextPage] = useState<number|null>(null); const [githubLoading, setGithubLoading] = useState(false);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const input = useRef<HTMLInputElement>(null); const diffInput = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(busy); const closeRef = useRef(close); busyRef.current = busy; closeRef.current = close;
  const title = type === 'invite' ? 'Invite a teammate' : type === 'upload-diff' ? 'Review a pull request' : type === 'github' ? 'Connect GitHub' : type === 'gitlab' ? 'Connect GitLab' : type === 'upload' ? 'Upload a project' : 'Add a repository';
  useEffect(() => {
    if (type !== 'add-repo' && type !== 'github') return;
    let active = true;
    void api<{connected:boolean}>('/integrations/github/status').then(status => {
      if (active) { setGithubConnected(status.connected); if (status.connected) void loadGithubRepos(1); }
    }).catch(() => { if (active) setGithubConnected(false); });
    return () => { active = false; };
  }, [type]);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const closeButton = dialogRef.current?.querySelector<HTMLElement>('.dialog-close'); closeButton?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busyRef.current) closeRef.current();
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const controls = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])'))
        .filter(control => control.getClientRects().length > 0 && control.getAttribute('aria-hidden') !== 'true');
      if (!controls.length) return;
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls[controls.length - 1]?.focus(); }
      else if (!event.shiftKey && document.activeElement === controls[controls.length - 1]) { event.preventDefault(); controls[0]?.focus(); }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('keydown', onKeyDown); document.body.style.overflow = previousOverflow; previous?.focus(); };
  }, []);
  async function perform(action: () => Promise<void>) { setBusy(true); setError(''); try { await action(); } catch (e) { setError(e instanceof Error ? e.message : 'The request failed. Please try again.'); } finally { setBusy(false); } }
  async function connect() {
    let parsed: URL;
    try { parsed = new URL(url.trim()); } catch { throw new Error('Enter a valid public HTTPS repository URL.'); }
    if (parsed.protocol !== 'https:' || parsed.port && parsed.port !== '443' || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('Use a public GitHub or GitLab HTTPS repository URL without credentials, query strings, or fragments.');
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'github.com' && host !== 'gitlab.com') throw new Error('Only public repositories hosted on GitHub.com or GitLab.com can be connected by URL.');
    const segments = parsed.pathname.split('/').filter(Boolean);
    const isGitHub = host === 'github.com';
    if ((isGitHub && segments.length !== 2) || (!isGitHub && (segments.length < 2 || segments.includes('-'))))
      throw new Error('Paste the repository root URL, for example https://github.com/owner/repository.');
    if (segments.some(segment => segment === '.' || segment === '..' || /[\\/]/.test(decodeURIComponent(segment))))
      throw new Error('The repository URL contains an invalid path.');
    parsed.hostname = host;
    parsed.pathname = `/${segments.join('/')}`;
    const repoName = name.trim() || segments[segments.length - 1]?.replace(/\.git$/i, '');
    if (!repoName) throw new Error('Enter a repository name or URL.');
    const repository = await api<RepositoryDto>('/repositories', { method: 'POST', body: JSON.stringify({ name: repoName, url: parsed.toString() }) });
    await finishRepository(repository);
  }
  async function loadGithubRepos(page: number) {
    setGithubLoading(true);
    setError('');
    try {
      const result = await api<{items:typeof githubRepos;nextPage:number|null}>(`/integrations/github/repositories?page=${page}`);
      setGithubRepos(current => page === 1 ? result.items : [...current, ...result.items]);
      setGithubNextPage(result.nextPage);
      if (!selectedGithubRepo && result.items.length) setSelectedGithubRepo(result.items[0].id);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'GitHub repositories could not be loaded. Reconnect GitHub and try again.');
      if (error instanceof ApiError && error.status === 409) setGithubConnected(false);
    } finally { setGithubLoading(false); }
  }
  async function connectSelectedGithubRepo() {
    const repo = githubRepos.find(item => item.id === selectedGithubRepo);
    if (!repo) throw new Error('Choose a repository from your GitHub account.');
    const repository = await api<RepositoryDto>('/repositories', { method: 'POST', body: JSON.stringify({ name: repo.name, url: repo.url }) });
    await finishRepository(repository);
  }
  async function connectGithub() { await perform(() => beginGitHubConnect('/dashboard?github=connected')); }
  async function upload() {
    if (!file) throw new Error('Choose a ZIP file first.');
    if (file.size > 250 * 1024 * 1024) throw new Error('ZIP files must be 250 MB or smaller.');
    if (!/\.zip$/i.test(file.name)) throw new Error('Choose a .zip archive.');
    const data = new FormData(); data.append('file', file); if (name.trim()) data.append('name', name.trim());
    const repository = await api<RepositoryDto>('/repositories/upload', { method: 'POST', body: data });
    await finishRepository(repository);
  }
  async function finishRepository(repository: RepositoryDto) {
    // The create/upload request has already committed the repository. Close the
    // form before refreshing so a transient dashboard refresh failure cannot
    // make a successful import look retryable (and create duplicates).
    close();
    let refreshFailed = false;
    try { await repositoryCreated(repository.id); }
    catch { refreshFailed = true; }
    await analyze(repository.id);
    if (refreshFailed) onComplete('Repository saved. The workspace summary could not refresh; reload the page if it is not visible.');
  }
  function selectZip(selected: File | null) {
    setFile(selected);
    setUrl('');
    setError(selected && !/\.zip$/i.test(selected.name) ? 'Choose a .zip archive.' : selected && selected.size > 250 * 1024 * 1024 ? 'ZIP files must be 250 MB or smaller.' : '');
  }
  function selectDiff(selected: File | null) {
    setDiff(selected);
    setError(selected && !/\.(diff|patch|txt)$/i.test(selected.name) ? 'Choose a .diff or .patch file.' : selected && selected.size > 1_000_000 ? 'Diff files must be 1 MB or smaller.' : '');
  }
  async function invite() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) throw new Error('Enter a valid email address.');
    await api('/team/invites', { method: 'POST', body: JSON.stringify({ email: inviteEmail, role }) });
    close(); onComplete(`Invitation created for ${inviteEmail}`);
  }
  async function review() {
    if (!diff) throw new Error('Choose a .diff or .patch file first.');
    if (!/\.(diff|patch|txt)$/i.test(diff.name)) throw new Error('Choose a .diff or .patch file.');
    if (diff.size > 1_000_000) throw new Error('Diff files must be 1 MB or smaller.');
    const headers = new Headers({ 'Content-Type': 'text/plain' });
    if (repositoryId) headers.set('X-Repository-Id', repositoryId);
    const result = await api<{ title: string }>('/pr-review', { method: 'POST', headers, body: await diff.text() });
    close(); onComplete(`${result.title} generated`);
  }
  return <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) close(); }}><div ref={dialogRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby="product-dialog-title"><button className="dialog-close" onClick={close} aria-label="Close dialog" disabled={busy}><X size={17}/></button>
    {type === 'analysis' ? <><div className="analysis-animation"><div className="analysis-orbit"/><Sparkles size={28}/></div><div className="eyebrow centered">SAGE IS ON THE CASE</div><h2 id="product-dialog-title" className="dialog-title centered">Reading between<br/>the lines.</h2><p className="dialog-sub centered">Cloning, indexing, and mapping your source files.</p><div className="analysis-steps">{['Cloning repository','Reading files','Parsing dependencies','Building code graph','Generating embeddings','AI analysis'].map((s,i)=><div key={s} className="analysis-step"><span className={i===0?'step-active':'step-pending'}>{i===0?<span/>:'·'}</span>{s}<small>{i===0?'RUNNING':'QUEUED'}</small></div>)}</div><div className="analysis-progress"><span/></div><button className="text-link analysis-cancel" onClick={close}>Continue in background <ArrowRight size={13}/></button></>
    : type === 'invite' ? <><div className="dialog-icon"><Users size={20}/></div><div className="eyebrow">GROW TOGETHER</div><h2 id="product-dialog-title" className="dialog-title">{title}</h2><p className="dialog-sub">Invite a teammate to this workspace.</p><label className="field-label" htmlFor="invite-email">EMAIL ADDRESS</label><input id="invite-email" className="form-input" type="email" required value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} placeholder="teammate@company.com"/><label className="field-label field-spaced" htmlFor="invite-role">ROLE</label><select id="invite-role" className="form-input" value={role} onChange={e=>setRole(e.target.value)}><option>Developer</option><option>Admin</option><option>Viewer</option></select>{error&&<p className="auth-error" role="alert">{error}</p>}<button className="button button-primary dialog-submit" disabled={busy} onClick={()=>perform(invite)}>{busy?'Sending…':'Send invitation'} <ArrowRight size={14}/></button></>
    : type === 'upload-diff' ? <>
      <div className="dialog-icon"><GitBranch size={20}/></div>
      <div className="eyebrow">AI REVIEWER</div>
      <h2 id="product-dialog-title" className="dialog-title">{title}</h2>
      <p className="dialog-sub">Upload a unified diff for grounded bug, security, and performance feedback.</p>
      <button type="button" className="dropzone diff-drop" disabled={busy} onClick={()=>diffInput.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();selectDiff(e.dataTransfer.files[0]??null)}}>
        <Upload size={19}/>
        <b>{diff?.name ?? 'Choose a .diff or .patch file'}</b>
        <span>{diff?'Selected · click to change file':'Drop a file here or click to browse · up to 1 MB'}</span>
      </button>
      <input ref={diffInput} className="visually-hidden" type="file" accept=".diff,.patch,.txt,text/plain" aria-label="Choose a pull request diff file" onChange={e=>selectDiff(e.target.files?.[0]??null)}/>
      {error&&<p className="auth-error" role="alert">{error}</p>}
      <button className="button button-primary dialog-submit" disabled={busy||!diff||diff.size>1_000_000|| !/\.(diff|patch|txt)$/i.test(diff.name)} onClick={()=>perform(review)}>{busy?'Reviewing…':'Review diff'} <ArrowRight size={14}/></button>
    </>
    : <><div className="dialog-icon"><GitBranch size={20}/></div><div className="eyebrow">REPOSITORY SETUP</div><h2 id="product-dialog-title" className="dialog-title">{title}</h2><p className="dialog-sub">Connect GitHub to browse public and private repositories, paste a public URL, or upload a ZIP.</p><div className="provider-buttons"><button type="button" disabled={busy} onClick={()=>void connectGithub()}><Github size={17}/>{githubConnected?'Reconnect GitHub':'Connect GitHub'}</button><button type="button" onClick={()=>{setError('GitLab account linking is not configured yet. Public GitLab repositories can be added by URL.');setUrl('')}}><GitBranch size={17}/> GitLab URL</button></div>{githubConnected&&<><label className="field-label field-spaced" htmlFor="github-repo-search">YOUR GITHUB REPOSITORIES</label><input id="github-repo-search" className="form-input" value={githubRepoSearch} onChange={e=>setGithubRepoSearch(e.target.value)} placeholder="Search your repositories"/><select className="form-input" aria-label="Select a GitHub repository" value={selectedGithubRepo} onChange={e=>setSelectedGithubRepo(e.target.value)}><option value="">Choose a repository…</option>{githubRepos.filter(repo=>`${repo.fullName} ${repo.language??''}`.toLowerCase().includes(githubRepoSearch.toLowerCase())).map(repo=><option key={repo.id} value={repo.id}>{repo.fullName}{repo.isPrivate?' · Private':''}{repo.language?` · ${repo.language}`:''}</option>)}</select>{githubNextPage&&<button type="button" className="text-link" disabled={githubLoading} onClick={()=>void loadGithubRepos(githubNextPage)}>{githubLoading?'Loading repositories…':'Load more repositories'}</button>}{!githubRepos.length&&!githubLoading&&<p className="dialog-sub">No repositories were returned for this GitHub account.</p>}<button className="button button-primary dialog-submit" disabled={busy||githubLoading||!selectedGithubRepo} onClick={()=>perform(connectSelectedGithubRepo)}>{busy?'Connecting…':'Add selected repository'} <ArrowRight size={14}/></button></>}<div className="field-label field-spaced">OR CONNECT A PUBLIC REPOSITORY URL</div><label className="field-label" htmlFor="repository-url">REPOSITORY HTTPS URL</label><input id="repository-url" className="form-input" value={url} onChange={e=>{setUrl(e.target.value);setFile(null);if(input.current)input.current.value='';setError('')}} placeholder="https://github.com/org/repository"/><label className="field-label field-spaced" htmlFor="repository-name">REPOSITORY NAME <span>OPTIONAL</span></label><input id="repository-name" className="form-input" value={name} onChange={e=>setName(e.target.value)} placeholder="my-awesome-project"/><button className="button button-primary dialog-submit" disabled={busy||!url.trim()} onClick={()=>perform(connect)}>{busy?'Connecting…':'Connect repository URL'} <ArrowRight size={14}/></button><div className="field-label field-spaced">OR UPLOAD A PROJECT ZIP</div><button className="dropzone" type="button" onClick={()=>input.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();selectZip(e.dataTransfer.files[0]??null)}}><Upload size={19}/><b>{file?.name ?? 'Choose or drop a project ZIP'}</b><span>{file?'Ready to upload':'Maximum file size 250 MB'}</span></button><input ref={input} hidden type="file" accept=".zip,application/zip" onChange={e=>selectZip(e.target.files?.[0]??null)}/>{error&&<p className="auth-error" role="alert">{error}</p>}<button className="button button-primary dialog-submit" disabled={busy||!file||(file.size>250*1024*1024||!/\.zip$/i.test(file.name))} onClick={()=>perform(upload)}>{busy?'Uploading…':'Upload & analyze'} <ArrowRight size={14}/></button><div className="dialog-security"><LockKeyhole size={12}/> Private to your workspace</div></>}
  </div></div>;
}
