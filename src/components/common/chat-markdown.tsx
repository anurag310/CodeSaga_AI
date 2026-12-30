import type { ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';

type Props = {
  content: string;
  messageId: string;
  copiedKey: string;
  onCopy: (code: string, key: string) => void;
};

export function ChatMarkdown({ content, messageId, copiedKey, onCopy }: Props) {
  const parts = content.split(/```([^\n]*)\n([\s\S]*?)```/g);
  const rendered: ReactNode[] = [];

  for (let index = 0; index < parts.length; index += 3) {
    appendParagraphs(rendered, parts[index], messageId, index);
    if (parts[index + 2] !== undefined) {
      const key = `${messageId}-${index}`;
      rendered.push(<CodeSnippet key={key} language={parts[index + 1].trim()} code={parts[index + 2]} copied={copiedKey === key} onCopy={() => onCopy(parts[index + 2], key)} />);
    }
  }
  return rendered;
}

export function parseSourcePaths(json: string) {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch { return []; }
}

function appendParagraphs(target: ReactNode[], text: string, messageId: string, blockIndex: number) {
  if (!text) return;
  text.split('\n').forEach((line, lineIndex) => {
    const key = `${messageId}-${blockIndex}-${lineIndex}`;
    target.push(line ? <p key={key}>{formatInline(line)}</p> : <br key={key} />);
  });
}

function CodeSnippet({ language, code, copied, onCopy }: { language: string; code: string; copied: boolean; onCopy: () => void }) {
  return <div className="ai-chat-code">
    <div><span>{language || 'code'}</span><button type="button" onClick={onCopy} title="Copy code">{copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}</button></div>
    <pre><code>{code.replace(/\n$/, '')}</code></pre>
  </div>;
}

function formatInline(line: string) {
  return line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, index) => {
    if (part.startsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return part;
  });
}
