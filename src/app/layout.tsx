import type { Metadata } from 'next';
import './globals.css';
import '../components/workspace-controls.css';
import './ui-overflow.css';

export const metadata: Metadata = { title: 'CodeSage AI — Understand your codebase', description: 'Your AI-powered legacy code engineer.' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
