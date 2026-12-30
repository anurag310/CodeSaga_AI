'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, MessageSquare, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { ChatMarkdown, parseSourcePaths } from './common/chat-markdown';
import './ai-chat-view.css';

type RepositoryChoice = { id?: string; name: string };
type Conversation = { id: string; repositoryId: string; threadId: string; title: string; createdAt: string; updatedAt: string };
type Message = { id: string; repositoryId: string; threadId: string; role: 'user' | 'assistant'; content: string; sourcesJson?: string; createdAt: string };

const suggestions = ['Explain the authentication flow', 'Where does payment logic live?', 'Find performance bottlenecks', 'How are database models connected?'];

export function AiChatView({ repositories, repositoryId, onRepositoryChange }: {
  repositories: RepositoryChoice[];
  repositoryId: string;
  onRepositoryChange: (id: string) => void;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeThread, setActiveThread] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');

  const loadConversations = useCallback(async (repoId: string, preferredThread?: string) => {
    if (!repoId) { setConversations([]); setActiveThread(''); setMessages([]); return; }
    setLoading(true);
    setError('');
    try {
      let rows = await api<Conversation[]>(`/repositories/${repoId}/conversations`);
      if (!rows.length) {
        const first = await api<Conversation>(`/repositories/${repoId}/conversations`, { method: 'POST', body: JSON.stringify({ title: 'New conversation' }) });
        rows = [first];
      }
      setConversations(rows);
      const selected = rows.find(row => row.threadId === preferredThread) ?? rows[0];
      setActiveThread(selected.threadId);
      await loadMessages(repoId, selected.threadId);
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Could not load chat history.');
      setConversations([]); setActiveThread(''); setMessages([]);
    } finally { setLoading(false); }
  }, []);

  const loadMessages = useCallback(async (repoId: string, threadId: string) => {
    if (!repoId || !threadId) { setMessages([]); return; }
    try { setMessages(await api<Message[]>(`/repositories/${repoId}/chat?threadId=${encodeURIComponent(threadId)}`)); }
    catch (exception) { setError(exception instanceof ApiError ? exception.message : 'Could not load this conversation.'); }
  }, []);

  useEffect(() => { void loadConversations(repositoryId); }, [repositoryId, loadConversations]);

  async function selectConversation(threadId: string) {
    setActiveThread(threadId); setError('');
    await loadMessages(repositoryId, threadId);
  }

  async function createConversation() {
    if (!repositoryId || loading || sending) return;
    setError(''); setLoading(true);
    try {
      const created = await api<Conversation>(`/repositories/${repositoryId}/conversations`, { method: 'POST', body: JSON.stringify({ title: 'New conversation' }) });
      setConversations(rows => [created, ...rows]); setActiveThread(created.threadId); setMessages([]); setDraft('');
    } catch (exception) { setError(exception instanceof ApiError ? exception.message : 'Could not create a conversation.'); }
    finally { setLoading(false); }
  }

  async function renameConversation(conversation: Conversation) {
    const title = window.prompt('Rename conversation', conversation.title)?.trim();
    if (!title || title === conversation.title) return;
    try {
      const updated = await api<Conversation>(`/repositories/${repositoryId}/conversations/${encodeURIComponent(conversation.threadId)}`, { method: 'PUT', body: JSON.stringify({ title }) });
      setConversations(rows => rows.map(row => row.threadId === updated.threadId ? updated : row));
    } catch (exception) { setError(exception instanceof ApiError ? exception.message : 'Could not rename the conversation.'); }
  }

  async function deleteConversation(conversation: Conversation) {
    if (!window.confirm(`Delete “${conversation.title}” and its messages?`)) return;
    try {
      await api<void>(`/repositories/${repositoryId}/conversations/${encodeURIComponent(conversation.threadId)}`, { method: 'DELETE' });
      const next = conversations.filter(row => row.threadId !== conversation.threadId);
      setConversations(next);
      if (activeThread === conversation.threadId) {
        setActiveThread(''); setMessages([]);
        if (next.length) await selectConversation(next[0].threadId);
        else await loadConversations(repositoryId);
      }
    } catch (exception) { setError(exception instanceof ApiError ? exception.message : 'Could not delete the conversation.'); }
  }

  async function sendMessage(value = draft) {
    const message = value.trim();
    if (!message || !repositoryId || !activeThread || sending) return;
    setDraft(''); setError(''); setSending(true);
    try {
      const result = await api<{ answer: string }>(`/repositories/${repositoryId}/chat`, { method: 'POST', body: JSON.stringify({ message, threadId: activeThread }) });
      const rows = await api<Message[]>(`/repositories/${repositoryId}/chat?threadId=${encodeURIComponent(activeThread)}`);
      setMessages(rows); setConversations(current => current.map(row => row.threadId === activeThread ? { ...row, title: row.title === 'New conversation' ? message.slice(0, 80) : row.title, updatedAt: new Date().toISOString() } : row));
      if (!result.answer) setError('Sage did not return an answer. Try again.');
    } catch (exception) { setDraft(message); setError(exception instanceof ApiError ? exception.message : 'Could not reach Sage. Please try again.'); }
    finally { setSending(false); }
  }

  async function copyCode(code: string, key: string) {
    try { await navigator.clipboard.writeText(code); setCopied(key); window.setTimeout(() => setCopied(''), 1400); }
    catch { setError('Clipboard access is unavailable in this browser.'); }
  }

  const repositoryName = repositories.find(repo => repo.id === repositoryId)?.name ?? '';
  const activeConversation = conversations.find(row => row.threadId === activeThread);

  return <div className="ai-chat-layout">
    <aside className="ai-chat-history">
      <div className="ai-chat-history-head"><div><b>Conversations</b><small>{conversations.length} saved</small></div><button aria-label="New conversation" title="New conversation" onClick={createConversation} disabled={!repositoryId || loading || sending}><Plus size={15}/></button></div>
      <label className="ai-chat-repository"><span>REPOSITORY</span><div><select value={repositoryId} onChange={event => onRepositoryChange(event.target.value)} aria-label="Chat repository"><option value="">Select repository</option>{repositories.map(repo => <option key={repo.id ?? repo.name} value={repo.id ?? ''}>{repo.name}</option>)}</select><ChevronDown size={13}/></div></label>
      <div className="ai-chat-thread-list">{conversations.map(conversation => <div key={conversation.threadId} className={`ai-chat-thread-row ${activeThread === conversation.threadId ? 'active' : ''}`}><button className="ai-chat-thread-select" onClick={() => void selectConversation(conversation.threadId)} title={conversation.title}><MessageSquare size={13}/><span>{conversation.title}</span></button><button className="ai-chat-thread-action" title="Rename conversation" aria-label={`Rename ${conversation.title}`} onClick={() => void renameConversation(conversation)}><Pencil size={12}/></button><button className="ai-chat-thread-action danger" title="Delete conversation" aria-label={`Delete ${conversation.title}`} onClick={() => void deleteConversation(conversation)}><Trash2 size={12}/></button></div>)}
        {!repositoryId && <p className="ai-chat-history-empty">Select a repository to see its conversations.</p>}
        {repositoryId && !loading && conversations.length === 0 && <p className="ai-chat-history-empty">No conversations yet.</p>}
      </div>
      <div className="ai-chat-history-note"><Sparkles size={14}/><span>Each conversation stays scoped to its selected repository.</span></div>
    </aside>
    <section className="chat-view">
      <div className="chat-context"><div className="ai-chat-active-title"><div className="repo-avatar violet">{repositoryName.slice(0, 1).toUpperCase() || '?'}</div><span><b>{activeConversation?.title ?? (repositoryName ? 'Loading conversation…' : 'Select repository')}</b><small>{repositoryName ? `${repositoryName} · Repository context` : 'Choose a repository first'}</small></span></div><span className="context-index"><i/> {repositoryName ? 'Repository context active' : 'No repository selected'}</span></div>
      <div className="chat-messages" aria-live="polite">
        {error && <div className="inline-error" role="alert">{error}</div>}
        {loading && <div className="chat-welcome" role="status"><div className="chat-sage"><Sparkles size={21}/></div><h2>Loading your conversation…</h2><p>Getting the saved messages for {repositoryName}.</p><div className="analysis-progress"><span/></div></div>}
        {!loading && !repositoryId && <div className="chat-welcome"><div className="chat-sage"><Sparkles size={21}/></div><h2>Every line has a story.</h2><p>Connect or select a repository to ask Sage about its code.</p></div>}
        {!loading && repositoryId && messages.length === 0 && <div className="chat-welcome"><div className="chat-sage"><Sparkles size={21}/></div><h2>Every line has a story.</h2><p>Ask Sage about <b>{repositoryName}</b>. Answers use only evidence retrieved from this repository.</p><div className="suggestion-grid">{suggestions.map(suggestion => <button key={suggestion} onClick={() => void sendMessage(suggestion)} disabled={!activeThread || sending}><span><MessageSquare size={14}/></span>{suggestion}<ArrowRight size={13}/></button>)}</div></div>}
        {!loading && messages.map(message => <article key={message.id} className={`ai-chat-message ${message.role === 'user' ? 'from-user' : ''}`}><div className="ai-chat-message-head"><div className="chat-sage small-sage">{message.role === 'assistant' ? <Sparkles size={14}/> : 'AS'}</div><b>{message.role === 'assistant' ? 'SAGE' : 'You'}</b><time>{new Date(message.createdAt).toLocaleString()}</time></div><div className="ai-chat-answer"><ChatMarkdown content={message.content} messageId={message.id} copiedKey={copied} onCopy={copyCode}/></div>{message.sourcesJson && message.sourcesJson !== '[]' && <div className="ai-chat-sources"><b>Relevant files</b>{parseSourcePaths(message.sourcesJson).map(path => <code key={path}>{path}</code>)}</div>}</article>)}
        {sending && <div className="ai-chat-pending" role="status"><span className="scan-pulse"/> Sage is searching the repository…</div>}
      </div>
      <form className="chat-composer ai-chat-composer" onSubmit={event => { event.preventDefault(); void sendMessage(); }}><textarea aria-label="Ask Sage" placeholder={repositoryId ? 'Ask a follow-up about this codebase…' : 'Select a repository to start'} value={draft} disabled={!repositoryId || !activeThread || loading || sending} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }}/><div className="composer-bottom"><div><span><MessageSquare size={13}/> {activeConversation?.title ?? 'Select a conversation'}</span><span>↵ to send · Shift+↵ for a new line</span></div><button type="submit" className="send-button" aria-label="Send message" disabled={!repositoryId || !activeThread || !draft.trim() || sending}>{sending ? '…' : <ArrowRight size={16}/>}</button></div></form>
      <div className="chat-disclaimer">Sage can make mistakes. Verify important answers against the cited source files.</div>
    </section>
  </div>;
}

