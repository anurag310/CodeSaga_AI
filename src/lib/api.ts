export type ApiUser = { id: string; name: string; email: string; role: string };
export type AuthSession = { accessToken: string; expiresAt: string; user: ApiUser };
export type RepositoryDto = {
  id: string; name: string; owner: string; sourceUrl: string; language: string; framework: string;
  sizeBytes: number; branches: number; branch: string; lastCommit: string; contributors: number;
  health: number; status: string; analysisError?: string | null; fileCount: number; createdAt: string; updatedAt: string;
};

const API_ROOT = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5200/api').replace(/\/$/, '');
const TOKEN_KEY = 'codesage.access-token';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); this.name = 'ApiError'; }
}

export function getAccessToken() { return typeof window === 'undefined' ? null : window.localStorage.getItem(TOKEN_KEY); }
export function saveSession(session: AuthSession) { window.localStorage.setItem(TOKEN_KEY, session.accessToken); window.localStorage.setItem('codesage.user', JSON.stringify(session.user)); }
export function clearSession() { window.localStorage.removeItem(TOKEN_KEY); window.localStorage.removeItem('codesage.user'); }
export function beginExternalSignIn(provider: 'google' | 'github') {
  const origin = window.location.origin;
  window.location.assign(`${API_ROOT}/auth/external/${provider}/start?returnUrl=${encodeURIComponent('/dashboard')}&frontend=${encodeURIComponent(origin)}`);
}
export async function beginGitHubConnect(returnUrl: string) {
  const result = await api<{url:string}>('/integrations/github/connect-ticket', { method: 'POST', body: JSON.stringify({ returnUrl }) });
  window.location.assign(new URL(result.url, API_ROOT).toString());
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try { response = await fetch(`${API_ROOT}${path.startsWith('/') ? path : `/${path}`}`, { ...init, headers, cache: 'no-store' }); }
  catch { throw new ApiError(`CodeSage API is unavailable at ${API_ROOT}. Start the backend and try again.`, 0); }
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    try { const data = await response.json(); message = data.error ?? data.title ?? Object.values(data.errors ?? {}).flat().join(' ') ?? message; } catch { /* use status message */ }
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function signIn(email: string, password: string) {
  const session = await api<AuthSession>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  saveSession(session); return session;
}
export async function signUp(name: string, email: string, password: string) {
  const session = await api<AuthSession>('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) });
  saveSession(session); return session;
}
export async function signInDemo() {
  const session = await api<AuthSession>('/auth/demo', { method: 'POST' }); saveSession(session); return session;
}
