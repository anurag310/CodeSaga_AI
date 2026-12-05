'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AuthSession, saveSession } from '../../../lib/api';

export default function ExternalAuthCallback() {
  const router = useRouter();
  const [message, setMessage] = useState('Finishing secure sign-in…');
  const processed = useRef(false);

  useEffect(() => {
    // Next.js Strict Mode replays effects during development. The session is
    // carried in a one-time URL fragment, so process it only once per mount.
    if (processed.current) return;
    processed.current = true;
    try {
      const encoded = new URLSearchParams(window.location.hash.slice(1)).get('session');
      if (!encoded) throw new Error('The sign-in response was missing.');
      const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), char => char.charCodeAt(0));
      const session = JSON.parse(new TextDecoder().decode(bytes)) as AuthSession;
      if (!session.accessToken || !session.user?.id || !session.expiresAt) throw new Error('The sign-in response was invalid.');
      saveSession(session);
      window.history.replaceState({}, '', window.location.pathname);
      router.replace('/dashboard');
    } catch (error) {
      if (process.env.NODE_ENV === 'development') console.error('CodeSage external sign-in callback failed:', error instanceof Error ? error.message : 'Unknown callback error');
      setMessage(error instanceof Error && error.name === 'SecurityError'
        ? 'This browser blocked local storage. Enable site storage for CodeSage and try again.'
        : 'The sign-in response could not be saved. Please try again.');
      window.setTimeout(() => router.replace('/login?oauth_error=oauth_failed'), 1200);
    }
  }, [router]);

  return <main className="auth-shell"><div className="auth-card" role="status"><div className="auth-spark">✦</div><h1>{message}</h1><p>Your account is being connected securely.</p></div></main>;
}
