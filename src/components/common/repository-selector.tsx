'use client';

import { useEffect, useState } from 'react';
import { api, RepositoryDto } from '../../lib/api';

export function RepositorySelector({ value, onChange, label = 'Select repository' }: { value: string; onChange: (id: string) => void; label?: string }) {
  const [repositories, setRepositories] = useState<RepositoryDto[]>([]);
  useEffect(() => {
    let active = true;
    api<RepositoryDto[]>('/repositories').then(rows => { if (active) setRepositories(rows); }).catch(() => { if (active) setRepositories([]); });
    return () => { active = false; };
  }, []);
  return <select className="select-small" aria-label={label} value={value} onChange={event => onChange(event.target.value)} disabled={!repositories.length}>
    {!value && <option value="">Select repository</option>}
    {repositories.map(repo => <option key={repo.id} value={repo.id}>{repo.name}</option>)}
  </select>;
}
