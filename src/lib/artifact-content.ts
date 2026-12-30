export type ArtifactCodeBlock = {
  language: string;
  hint: string;
  code: string;
};

/** Extract fenced code blocks from AI-authored Markdown without evaluating them. */
export function extractArtifactCodeBlocks(markdown: string): ArtifactCodeBlock[] {
  const blocks: ArtifactCodeBlock[] = [];
  const fence = /```([^\r\n`]*)\r?\n([\s\S]*?)\r?\n```/g;
  let match: RegExpExecArray | null;

  while ((match = fence.exec(markdown)) !== null) {
    const info = (match[1] ?? '').trim();
    const [language = '', ...hintParts] = info.split(/\s+/);
    const code = match[2].trimEnd();
    if (code) blocks.push({ language: language.toLowerCase(), hint: hintParts.join(' '), code });
  }

  return blocks;
}

/** Produce a safe local download name. The generated file is not written to the connected repository. */
export function artifactCodeFilename(language: string, index: number, hint = ''): string {
  const extensionByLanguage: Record<string, string> = {
    csharp: 'cs', cs: 'cs', typescript: 'ts', ts: 'ts', tsx: 'tsx', javascript: 'js', js: 'js', jsx: 'jsx',
    python: 'py', py: 'py', java: 'java', go: 'go', ruby: 'rb', php: 'php', sql: 'sql',
  };
  const fromHint = hint.match(/(?:^|\s)(?:file=)?["']?([\w./-]+\.(?:cs|tsx?|jsx?|py|java|go|rb|php|sql))["']?$/i)?.[1];
  const name = fromHint?.split(/[\\/]/).pop()?.replace(/[^\w.-]/g, '') ?? `codesage-generated-${index + 1}`;
  if (/\.[\w]+$/.test(name)) return name;
  return `${name}.${extensionByLanguage[language] ?? 'txt'}`;
}
