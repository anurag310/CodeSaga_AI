'use client';
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Database, KeyRound, LockKeyhole, Network, Search, Table2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { RepositorySelector } from './common/repository-selector';
import '../app/database-explorer.css';

type ApiEndpoint = { id: string; method: string; route: string; controller: string; description: string; parametersJson: string; responseJson: string };
type DbTable = { id: string; name: string; columnsJson: string; relationshipsJson: string };
type DbColumn = { name: string; type?: string; key?: string | null; nullable?: boolean; defaultValue?: string | null; sourcePath?: string };
type DbRelationship = { column: string; referencesTable: string; referencesColumn: string; cardinality?: string; source?: string };
type DbMetadata = { orm?: { name?: string; source?: string }; relationships: DbRelationship[] };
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
  const [filter, setFilter] = useState('');
  const [view, setView] = useState<'schema' | 'relationships'>('schema');
  useEffect(() => { setActiveRepositoryId(repositoryId); }, [repositoryId]);
  useEffect(() => { let alive = true; setTables([]); setSelected(''); setError(''); if (!activeRepositoryId) { setLoading(false); return () => { alive = false; }; } setLoading(true); api<DbTable[]>(`/repositories/${activeRepositoryId}/tables`).then(rows => { if (alive) { setTables(rows); setSelected(rows[0]?.name ?? ''); } }).catch(e => { if (alive) setError(e instanceof ApiError ? e.message : 'Could not load schema'); }).finally(() => { if (alive) setLoading(false); }); return () => { alive = false; }; }, [activeRepositoryId, revision]);
  const table = tables.find(x => x.name === selected) ?? tables[0];
  const parsedTables = useMemo(() => tables.map(item => ({ ...item, columns: parseColumns(item.columnsJson), metadata: parseMetadata(item.relationshipsJson) })), [tables]);
  const selectedTable = parsedTables.find(item => item.name === table?.name);
  const columns = selectedTable?.columns ?? [];
  const relationships = parsedTables.flatMap(item => item.metadata.relationships.map(relation => ({ ...relation, sourceTable: item.name })));
  const visibleTables = parsedTables.filter(item => item.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const totalColumns = parsedTables.reduce((count, item) => count + item.columns.length, 0);
  const orm = parsedTables.map(item => item.metadata.orm).find(item => item?.name)?.name ?? 'Not detected';
  const related = relationships.filter(item => item.sourceTable === table?.name || item.referencesTable === table?.name);

  return <div className="db-explorer">
    <section className="db-overview-grid" aria-label="Indexed schema overview">
      <DatabaseMetric label="Tables" value={String(tables.length)} detail="Found in repository source" icon={<Table2 size={15}/>} />
      <DatabaseMetric label="Columns" value={String(totalColumns)} detail="Read from schema definitions" icon={<Database size={15}/>} />
      <DatabaseMetric label="Relationships" value={String(relationships.length)} detail="Foreign key references" icon={<Network size={15}/>} />
      <DatabaseMetric label="ORM" value={orm} detail={orm === 'Not detected' ? 'No supported ORM found' : 'Detected from project files'} icon={<KeyRound size={15}/>} />
    </section>
    <div className="db-layout">
      <section className="panel db-list">
        <div className="panel-heading"><div><h3>Tables <span className="heading-count">{tables.length}</span></h3><p>Indexed from repository files</p></div><RepositorySelector value={activeRepositoryId} onChange={setActiveRepositoryId}/></div>
        <label className="db-table-search"><Search size={14}/><input aria-label="Search database tables" placeholder="Search tables..." value={filter} onChange={event => setFilter(event.target.value)} disabled={!activeRepositoryId || loading}/></label>
        <div className="db-table-list">{visibleTables.map(item=><button className={`db-table-row ${selected===item.name?'db-selected':''}`} key={item.id} onClick={()=>setSelected(item.name)}><div><Database size={15}/><b>{item.name}</b></div><span>{item.columns.length} cols</span><ChevronRight size={14}/></button>)}</div>
        {loading?<div className="empty-state">Loading schema…</div>:!activeRepositoryId?<div className="empty-state"><Database size={19}/><span>Select a repository to explore its tables.</span></div>:!tables.length&&!error&&<div className="empty-state"><Database size={19}/><span>Analyze a repository with SQL or model definitions to discover tables.</span></div>}
        {!!tables.length&&visibleTables.length===0&&<div className="empty-state">No tables match “{filter}”.</div>}
      </section>
      <section className="panel db-detail">
        {error&&<div className="inline-error" role="alert">{error}</div>}
        {selectedTable?<>
          <div className="db-detail-head"><div><div className="db-title"><Database size={19}/><h3>{selectedTable.name}</h3></div><p>Source indexed schema · {selectedTable.columns[0]?.sourcePath ?? 'Run analysis to refresh metadata'}</p></div><span className="status-pill status-ok"><i/>{columns.length} columns</span></div>
          <div className="db-detail-toolbar"><div className="db-view-switch" role="tablist" aria-label="Database detail view"><button role="tab" aria-selected={view==='schema'} className={view==='schema'?'active':''} onClick={()=>setView('schema')}>Columns</button><button role="tab" aria-selected={view==='relationships'} className={view==='relationships'?'active':''} onClick={()=>setView('relationships')}>Relationships <span>{related.length}</span></button></div><button className="button button-secondary" disabled={loading||!activeRepositoryId} onClick={()=>setRevision(x=>x+1)}>Refresh index <ChevronDown size={13}/></button></div>
          {view==='schema'?<div className="db-schema"><div className="schema-head"><b>COLUMN</b><b>TYPE</b><b>KEY</b><b>NULLABLE</b></div>{columns.length?columns.map(column=><div className="schema-row" key={`${selectedTable.id}-${column.name}`}><code>{column.name}</code><span>{column.type??'unknown'}</span><span className={column.key==='PK'?'pk-key':column.key?.startsWith('FK')?'fk-key':''}>{column.key==='PK'?<><KeyRound size={11}/> PK</>:column.key?.startsWith('FK')?column.key:'—'}</span><span>{column.nullable===undefined?'Unknown':column.nullable?'Yes':'No'}</span><span className="db-default">{column.defaultValue?`DEFAULT ${column.defaultValue}`:''}</span></div>):<div className="db-no-columns"><b>No column metadata indexed yet</b><span>Run Analyze again to extract SQL or model definitions from this repository.</span></div>}</div>:<RelationshipMap tableName={selectedTable.name} relationships={related} tables={tables} onSelect={setSelected}/>}
          <div className="db-source-note"><LockKeyhole size={13}/><span>Schema information is extracted from repository source files. Database credentials and live records are not accessed.</span></div>
        </>:<div className="empty-state"><Database size={22}/><b>{loading?'Loading schema…':'No schema indexed'}</b><span>{activeRepositoryId?'Analyze a repository containing migrations or model definitions.':'Select a repository to begin.'}</span></div>}
      </section>
    </div>
  </div>;
}

function DatabaseMetric({label,value,detail,icon}:{label:string;value:string;detail:string;icon:React.ReactNode}) { return <div className="panel db-metric"><div className="db-metric-icon">{icon}</div><span>{label}</span><b title={value}>{value}</b><small>{detail}</small></div>; }

function RelationshipMap({tableName,relationships,tables,onSelect}:{tableName:string;relationships:(DbRelationship&{sourceTable:string})[];tables:DbTable[];onSelect:(name:string)=>void}) {
  const actualRelations = relationships.filter(item=>item.referencesTable && tables.some(table=>table.name===item.referencesTable));
  return <div className="db-relationship-map"><div className="db-map-title"><div><Network size={16}/><b>Relationship map</b></div><span>From indexed foreign keys</span></div>
    {actualRelations.length?actualRelations.map((relation,index)=>{const outgoing=relation.sourceTable===tableName;const linkedTable=outgoing?relation.referencesTable:relation.sourceTable;return <div className="db-relation-card" key={`${relation.sourceTable}-${relation.column}-${index}`}><button className="db-relation-table" onClick={()=>onSelect(relation.sourceTable)}><Database size={14}/>{relation.sourceTable}</button><div className="db-relation-edge"><span>{outgoing?`${relation.column} → ${relation.referencesColumn}`:`${relation.referencesColumn} ← ${relation.column}`}</span><i/></div><button className="db-relation-table" onClick={()=>onSelect(linkedTable)}><Database size={14}/>{linkedTable}</button><small>{relation.cardinality??'many-to-one'}</small></div>}) : <div className="db-no-columns"><b>No foreign key relationships indexed</b><span>Relationships appear when source SQL contains REFERENCES constraints or model navigation properties.</span></div>}
  </div>;
}

function parseArray(value: string) { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; } }
function parseColumns(value: string): DbColumn[] { return parseArray(value).filter((item): item is DbColumn => item && typeof item === 'object' && typeof item.name === 'string'); }
function parseMetadata(value: string): DbMetadata { try { const parsed = JSON.parse(value); const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.relationships) ? parsed.relationships : []; return { orm: Array.isArray(parsed) ? undefined : parsed?.orm, relationships: rows.filter((item: unknown): item is DbRelationship => !!item && typeof item === 'object' && typeof (item as DbRelationship).referencesTable === 'string') }; } catch { return { relationships: [] }; } }
function formatJson(value: string, empty: string) { try { const parsed = JSON.parse(value); if (!parsed || (Array.isArray(parsed) && !parsed.length) || (typeof parsed === 'object' && !Array.isArray(parsed) && !Object.keys(parsed).length)) return empty; return JSON.stringify(parsed, null, 2); } catch { return value || empty; } }
