'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, Bell, Check, FileCode2, GitBranch, LoaderCircle, MessageSquare, Search, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';

type SearchResult = { type: string; id: string; repositoryId?: string | null; title: string; detail: string; href: string };
type Notice = { id: string; kind: string; title: string; detail: string; repositoryId?: string | null; createdAt: string; isRead: boolean };

export function GlobalSearchDialog({ open, onClose, onNavigate }: { open: boolean; onClose: () => void; onNavigate: (page: string) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);
  useEffect(() => {
    if (!open) { setQuery(''); setResults([]); setError(''); return; }
    const value = query.trim();
    if (value.length < 2) { setResults([]); setError(''); setLoading(false); return; }
    const current = ++request.current;
    const timer = window.setTimeout(async () => {
      setLoading(true); setError('');
      try { const rows = await api<SearchResult[]>(`/search?q=${encodeURIComponent(value)}`); if (request.current === current) setResults(rows); }
      catch (exception) { if (request.current === current) setError(exception instanceof Error ? exception.message : 'Search failed. Try again.'); }
      finally { if (request.current === current) setLoading(false); }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, query]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown); return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);
  if (!open) return null;
  const quickPages = ['Overview', 'Repositories', 'AI Chat', 'Architecture', 'API Explorer', 'Database', 'Tests', 'Refactoring', 'Documentation', 'PR Review', 'Team', 'Billing', 'Settings'];
  const filteredPages = quickPages.filter(page => !query.trim() || page.toLowerCase().includes(query.toLowerCase()));
  const chooseResult = (result: SearchResult) => { onClose(); if (result.href) router.push(result.href); };
  return <div className="overlay workspace-search-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="command-modal workspace-search-modal" role="dialog" aria-modal="true" aria-label="Search workspace">
      <div className="command-search"><Search size={18}/><input autoFocus aria-label="Search repositories, code, chats, and docs" placeholder="Search repositories, code, chats, and docs…" value={query} onChange={event => setQuery(event.target.value)}/>{loading ? <LoaderCircle className="workspace-spin" size={15}/> : <button className="workspace-search-close" aria-label="Close search" onClick={onClose}><X size={15}/></button>}</div>
      {query.trim().length < 2 ? <><div className="command-label">QUICK NAVIGATION</div>{filteredPages.slice(0, 7).map(page => <button className="command-option" key={page} onClick={() => { onClose(); onNavigate(page); }}><span>{page}</span><kbd>Open</kbd></button>)}</> : <>
        <div className="command-label">WORKSPACE RESULTS</div>
        {error && <div className="workspace-control-error" role="alert">{error}</div>}
        {!loading && !error && results.length === 0 && <div className="workspace-control-empty">No matching repositories, files, chats, docs, APIs, or database models.</div>}
        {results.map(result => <button className="command-option workspace-result" key={`${result.type}-${result.id}`} onClick={() => chooseResult(result)}><span className="workspace-result-icon">{result.type.toLowerCase().includes('repo') ? <GitBranch size={15}/> : result.type.toLowerCase().includes('chat') ? <MessageSquare size={15}/> : result.type.toLowerCase().includes('file') ? <FileCode2 size={15}/> : <Activity size={15}/>}</span><span className="workspace-result-copy"><b>{result.title}</b><small>{result.detail}</small></span><kbd>{result.type}</kbd></button>)}
      </>}
    </section>
  </div>;
}

export function NotificationBell({ onNavigate }: { onNavigate: (repositoryId?: string) => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const root = useRef<HTMLDivElement>(null);
  async function refresh() { setLoading(true); setError(''); try { setItems(await api<Notice[]>('/notifications')); } catch (exception) { setError(exception instanceof ApiError ? exception.message : 'Could not load notifications.'); } finally { setLoading(false); } }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointerDown); document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [open]);
  const unread = items.filter(item => !item.isRead).length;
  async function markAll() { try { await api('/notifications/read-all', { method: 'POST' }); setItems(rows => rows.map(row => ({ ...row, isRead: true }))); } catch (exception) { setError(exception instanceof Error ? exception.message : 'Could not update notifications.'); } }
  async function markRead(item: Notice) { if (item.isRead) return; setBusyId(item.id); try { await api(`/notifications/${item.id}/read`, { method: 'PATCH' }); setItems(rows => rows.map(row => row.id === item.id ? { ...row, isRead: true } : row)); } catch (exception) { setError(exception instanceof Error ? exception.message : 'Could not update notification.'); } finally { setBusyId(''); } }
  async function dismiss(item: Notice) { setBusyId(item.id); try { await api(`/notifications/${item.id}`, { method: 'DELETE' }); setItems(rows => rows.filter(row => row.id !== item.id)); } catch (exception) { setError(exception instanceof Error ? exception.message : 'Could not dismiss notification.'); } finally { setBusyId(''); } }
  return <div className="notification-root" ref={root}>
    <button className="icon-button notification-btn" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} onClick={() => setOpen(value => !value)}><Bell size={17}/>{unread > 0 && <i/>}</button>
    {open && <section className="notification-menu" role="dialog" aria-label="Notifications"><div className="notification-menu-head"><span><b>Notifications</b><small>{unread ? `${unread} unread` : 'All caught up'}</small></span><div><button disabled={!unread} onClick={markAll}>Mark all read</button><button aria-label="Refresh notifications" onClick={() => void refresh()}><Activity size={14}/></button></div></div>
      {error && <div className="workspace-control-error" role="alert">{error}</div>}{loading && <div className="workspace-control-empty">Loading notifications…</div>}{!loading && !error && items.length === 0 && <div className="workspace-control-empty">You’re all caught up. Repository and AI updates will appear here.</div>}
      {!loading && items.map(item => <div className={`notification-item ${item.isRead ? '' : 'notification-unread'}`} key={item.id}><button className="notification-item-main" onClick={async () => { await markRead(item); setOpen(false); onNavigate(item.repositoryId ?? undefined); }}><span className="notification-kind"><Activity size={14}/></span><span><b>{item.title}</b><small>{item.detail}</small><time>{new Date(item.createdAt).toLocaleString()}</time></span></button><button className="notification-dismiss" disabled={busyId === item.id} aria-label={`Dismiss ${item.title}`} onClick={() => void dismiss(item)}><X size={14}/></button></div>)}
      {items.length > 0 && <div className="notification-menu-foot"><Check size={13}/> Updates are saved to this workspace</div>}
    </section>}
  </div>;
}
