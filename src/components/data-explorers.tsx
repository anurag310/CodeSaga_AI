'use client';
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Database, LockKeyhole, Network, Search } from 'lucide-react';
import { api, ApiError, RepositoryDto } from '../lib/api';

type ApiEndpoint = { id: string; method: string; route: string; controller: string; description: string; parametersJson: string; responseJson: string };
type DbTable = { id: string; name: string; columnsJson: string; relationshipsJson: string };
function RepositorySelector({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [repositories, setRepositories] = useState<RepositoryDto[]>([]);
  useEffect(() => { let active = true; api<RepositoryDto[]>('/repositories').then(rows => { if (active) setRepositories(rows); }).catch(() => { if (active) setRepositories([]); }); return () => { active = false; }; }, []);
  return <select className="select-small" aria-label="Select repository" value={value} onChange={e => onChange(e.target.value)} disabled={!repositories.length}>
    {!value && <option value="">Select repository</option>}{repositories.map(repo => <option key={repo.id} value={repo.id}>{repo.name}</option>)}
  </select>;
}
export function ConnectedApiExplorer({ repositoryId }: { repositoryId: string }) {
  const [activeRepositoryId, setActiveRepositoryId] = useState(repositoryId);
  const [items, setItems] = useState<ApiEndpoint[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => { setActiveRepositoryId(repositoryId); }, [repositoryId]);
  useEffect(() => { let alive = true; setItems([]); setError(''); setFilter(''); if (!activeRepositoryId) { setLoading(false); return () => { alive = false; }; } setLoading(true); api<ApiEndpoint[]>(`/repositories/${activeRepositoryId}/endpoints`).then(x => { if (alive) setItems(x); }).catch(e => { if (alive) setError(e instanceof ApiError ? e.message : 'Could not load endpoints'); }).finally(() => { if (alive) setLoading(false); }); return () => { alive = false; }; }, [activeRepositoryId]);
  const shown = useMemo(() => items.filter(x => `${x.method} ${x.route} ${x.controller} ${x.description}`.toLowerCase().includes(filter.toLowerCase())), [items, filter]);
  return <section className="panel explorer-panel"><div className="explorer-controls"><RepositorySelector value={activeRepositoryId} onChange={setActiveRepositoryId}/><div className="repo-search"><Search size={14}/><input placeholder="Search endpoints, controllers..." value={filter} onChange={e=>setFilter(e.target.value)} disabled={!activeRepositoryId||loading}/></div><span className={`status-pill ${error?'status-warning':'status-ok'}`}><i/>{loading?'Loading endpoints…':`${items.length} indexed endpoints`}</span></div>{error&&<div className="inline-error" role="alert">{error}</div>}<div className="explorer-summary"><span><b>{items.length}</b> endpoints</span><span><i className="method-dot get"/> {items.filter(x=>x.method==='GET').length} GET</span><span><i className="method-dot post"/> {items.filter(x=>x.method==='POST').length} POST</span><span><i className="method-dot put"/> {items.filter(x=>x.method==='PUT').length} PUT</span><span><i className="method-dot del"/> {items.filter(x=>x.method==='DELETE').length} DELETE</span></div><div className="api-table"><div className="api-row api-header"><span>METHOD</span><span>ENDPOINT</span><span>CONTROLLER</span><span>DESCRIPTION</span><span/></div>{shown.map((e)=><details className="api-details" key={e.id}><summary className="api-row"><span><i className={`method-pill ${e.method.toLowerCase()}`}>{e.method}</i></span><code>{e.route}</code><span className="muted-code">{e.controller}</span><span className="muted-code">{e.description}</span><ChevronDown size={14}/></summary><div className="api-expanded"><div><b>Parameters</b><span>{formatJson(e.parametersJson,'No parameters discovered')}</span></div><div><b>Response</b><code>{formatJson(e.responseJson,'No response schema discovered')}</code></div><div><b>Authentication</b><span className="auth-required"><LockKeyhole size={12}/> Bearer token required</span></div></div></details>)}</div>{loading?<div className="empty-state">Loading indexed endpoints…</div>:!activeRepositoryId?<div className="empty-state">Select a repository to explore its APIs.</div>:!shown.length&&!error&&<div className="empty-state">{filter?'No endpoints match this search.':'No API endpoints found. Analyze this repository to index routes.'}</div>}</section>;
}

export function ConnectedDatabaseExplorer({ repositoryId }: { repositoryId: string }) {
  const [activeRepositoryId, setActiveRepositoryId] = useState(repositoryId);
  const [tables, setTables] = useState<DbTable[]>([]);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => { setActiveRepositoryId(repositoryId); }, [repositoryId]);
  useEffect(() => { let alive = true; setTables([]); setSelected(''); setError(''); if (!activeRepositoryId) { setLoading(false); return () => { alive = false; }; } setLoading(true); api<DbTable[]>(`/repositories/${activeRepositoryId}/tables`).then(rows => { if (alive) { setTables(rows); setSelected(rows[0]?.name ?? ''); } }).catch(e => { if (alive) setError(e instanceof ApiError ? e.message : 'Could not load schema'); }).finally(() => { if (alive) setLoading(false); }); return () => { alive = false; }; }, [activeRepositoryId, revision]);
  const table = tables.find(x => x.name === selected) ?? tables[0];
  let columns: { name: string; type?: string; key?: string }[] = [];
  try { columns = table ? JSON.parse(table.columnsJson) : []; } catch { columns = []; }
  return <div className="db-layout"><section className="panel db-list"><div className="panel-heading"><div><h3>Tables <span className="heading-count">{tables.length}</span></h3><p>Discovered schema</p></div><RepositorySelector value={activeRepositoryId} onChange={setActiveRepositoryId}/></div>{tables.map(t=><button className={`db-table-row ${selected===t.name?'db-selected':''}`} key={t.id} onClick={()=>setSelected(t.name)}><div><Database size={15}/><b>{t.name}</b></div><span>{parseArray(t.columnsJson).length} cols</span><ChevronRight size={14}/></button>)}{loading?<div className="empty-state">Loading schema…</div>:!activeRepositoryId?<div className="empty-state"><Database size={19}/><span>Select a repository to explore its tables.</span></div>:!tables.length&&!error&&<div className="empty-state"><Database size={19}/><span>Run repository analysis to discover tables.</span></div>}</section><section className="panel db-detail">{error&&<div className="inline-error" role="alert">{error}</div>}{table?<><div className="db-detail-head"><div><div className="db-title"><Database size={19}/><h3>{table.name}</h3></div><p>Indexed from the selected repository</p></div><span className="status-pill status-ok"><i/>{columns.length} columns</span></div><div className="db-schema"><div className="schema-head"><b>COLUMN</b><b>TYPE</b><b>KEY</b><b>NULLABLE</b></div>{columns.map((c,i)=><div className="schema-row" key={`${table.id}-${c.name}`}><code>{c.name}</code><span>{c.type??'unknown'}</span><span className={c.key==='PK'?'pk-key':c.key?.startsWith('FK')?'fk-key':''}>{c.key??'—'}</span><span>{i===0?'No':'Yes'}</span></div>)}</div><div className="er-placeholder"><div className="er-icon"><Network size={19}/></div><b>Entity relationship diagram</b><span>{formatJson(table.relationshipsJson,'No relationships discovered')}</span><button className="button button-secondary" disabled={loading||!activeRepositoryId} onClick={()=>setRevision(x=>x+1)}>Refresh schema <ChevronDown size={13}/></button></div></>:<div className="empty-state"><Database size={22}/><b>{loading?'Loading schema…':'No schema indexed'}</b><span>{activeRepositoryId?'Analyze a repository containing migrations or SQL definitions.':'Select a repository to begin.'}</span></div>}</section></div>;
}

function parseArray(value: string) { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; } }
function formatJson(value: string, empty: string) { try { const parsed = JSON.parse(value); if (!parsed || (Array.isArray(parsed) && !parsed.length) || (typeof parsed === 'object' && !Array.isArray(parsed) && !Object.keys(parsed).length)) return empty; return JSON.stringify(parsed, null, 2); } catch { return value || empty; } }
