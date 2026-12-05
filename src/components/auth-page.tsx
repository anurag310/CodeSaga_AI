'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Github, Sparkles } from 'lucide-react';
import { ApiError, api, beginExternalSignIn, signIn, signUp, signInDemo } from '../lib/api';

type AuthMode = 'login' | 'signup' | 'forgot';

export function AuthPage({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const errorCode = new URLSearchParams(window.location.search).get('oauth_error');
    if (!errorCode) return;
    const messages: Record<string, string> = {
      google_not_configured: 'Google sign-in is not configured yet. Add Google OAuth credentials to the backend .env file.',
      github_not_configured: 'GitHub sign-in is not configured yet. Add GitHub OAuth credentials to the backend .env file.',
      verified_email_required: 'Your provider must return a verified email address to create or link an account.',
      github_account_already_linked: 'That GitHub account is already connected to another CodeSage user.',
      external_account_already_linked: 'That provider account is already connected to another CodeSage user.',
      google_failed: 'Google sign-in did not complete. Please try again.',
      github_failed: 'GitHub sign-in did not complete. Please try again.',
      oauth_failed: 'Sign-in did not complete. Please try again.',
    };
    setError(messages[errorCode] ?? 'Sign-in could not be completed. Please try again.');
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  useEffect(() => {
    if (!error) return;
    const timeout = window.setTimeout(() => setError(''), 6000);
    return () => window.clearTimeout(timeout);
  }, [error]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setInfo('');
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get('name') ?? '').trim();
    const email = String(fields.get('email') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    const emailInput = form.elements.namedItem('email') as HTMLInputElement | null;

    if (mode === 'signup' && !name) {
      setError('Enter your name to create an account.');
      form.querySelector<HTMLInputElement>('[name="name"]')?.focus();
      return;
    }
    if (!email || emailInput?.validity.typeMismatch) {
      setError('Enter a valid work email address.');
      emailInput?.focus();
      return;
    }
    if (mode !== 'forgot' && !password) {
      setError('Enter your password to continue.');
      form.querySelector<HTMLInputElement>('[name="password"]')?.focus();
      return;
    }
    if (mode === 'signup' && password.length < 8) {
      setError('Choose a password with at least 8 characters.');
      form.querySelector<HTMLInputElement>('[name="password"]')?.focus();
      return;
    }

    setBusy(true);

    try {
      if (mode === 'forgot') {
        const result = await api<{ message: string }>('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email, password: '' }),
        });
        setInfo(result.message);
      } else if (mode === 'signup') {
        await signUp(name, email, password);
        router.replace('/dashboard');
      } else {
        await signIn(email, password);
        router.replace('/dashboard');
      }
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function openDemo() {
    if (busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await signInDemo();
      router.replace('/dashboard');
    } catch (exception) {
      setError(exception instanceof ApiError ? exception.message : 'Demo sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <main className="auth-shell">
      <Link href="/landing" className="landing-brand auth-brand" aria-label="CodeSage AI home">
        <span><Sparkles size={16} /></span>code<span>sage</span><i>AI</i>
      </Link>
      <div className="auth-card">
        <div className="auth-spark"><Sparkles size={19} /></div>
        <div className="section-eyebrow">
          {mode === 'login' ? 'WELCOME BACK' : mode === 'signup' ? 'YOUR CODEBASE, UNDERSTOOD' : 'ACCOUNT RECOVERY'}
        </div>
        <h1>{mode === 'login' ? 'Good to see you.' : mode === 'signup' ? 'Make yourself at home.' : 'Forgot your password?'}</h1>
        <p>{mode === 'login' ? 'Sign in and pick up where your team left off.' : mode === 'signup' ? 'Start understanding your codebase today.' : 'We’ll send you a link to reset your password.'}</p>

        <form noValidate onSubmit={submit}>
          {mode === 'signup' && <label>Full name<input name="name" autoComplete="name" maxLength={100} required placeholder="Alex Smith" /></label>}
          <label>Work email<input name="email" type="email" autoComplete="email" maxLength={254} required placeholder="you@company.com" /></label>
          {mode !== 'forgot' && <label>Password<input name="password" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'} /></label>}
          {mode === 'login' && <div className="auth-forgot"><span>Welcome back</span><Link href="/forgot-password">Forgot password?</Link></div>}
          {info && <div className="auth-info" role="status">{info}</div>}
          <button className="auth-submit" disabled={busy} type="submit">
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create your free account' : 'Send reset link'}
            {!busy && <ArrowRight size={15} />}
          </button>
        </form>

        {mode !== 'forgot' && <>
          <div className="auth-or"><span /> OR CONTINUE WITH <span /></div>
          <div className="auth-social">
            <button type="button" disabled={busy} onClick={() => beginExternalSignIn('github')}><Github size={16} /> GitHub</button>
            <button type="button" disabled={busy} onClick={() => beginExternalSignIn('google')}><b className="google-mark">G</b> Google</button>
          </div>
        </>}

        {mode === 'login' ? <div className="auth-switch">New to CodeSage? <Link href="/signup">Create an account</Link></div>
          : mode === 'signup' ? <div className="auth-switch">Already have an account? <Link href="/login">Sign in</Link></div>
            : <div className="auth-switch"><Link href="/login">← Back to sign in</Link></div>}
        {mode === 'login' && <div className="auth-switch demo-switch"><button type="button" disabled={busy} onClick={openDemo}>{busy ? 'Opening workspace…' : 'Open demo workspace'}</button></div>}
      </div>
      <div className="auth-legal">By continuing, you agree to our <a href="#terms">Terms of Service</a> and <a href="#privacy">Privacy Policy</a>.</div>
      <div className="auth-decoration">✳</div>
    </main>
    {mounted && error && createPortal(<div className="auth-toast" role="alert"><span className="auth-toast-icon">!</span><span>{error}</span><button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button></div>, document.body)}
    </>
  );
}
