import React from 'react';

interface MarkdownViewProps {
  markdown: string;
  onWikiLinkClick?: (title: string) => void;
}

function renderInline(
  text: string,
  onWikiLinkClick?: (title: string) => void
): React.ReactNode[] {
  // Match [[wikilink]], **bold**, `code`, or [label](url)
  const tokenRegex = /(\[\[[^\]]+\]\]|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  const parts: React.ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    const key = `${match.index}-${token}`;

    if (token.startsWith('[[') && token.endsWith(']]')) {
      const target = token.slice(2, -2).trim();
      parts.push(
        <button
          key={key}
          type="button"
          onClick={() => onWikiLinkClick?.(target)}
          className="inline font-medium text-blue-700 underline decoration-blue-700/40 underline-offset-2 transition-colors hover:text-blue-900 hover:decoration-blue-900 dark:text-blue-400 dark:decoration-blue-400/40 dark:hover:text-blue-300"
        >
          {target}
        </button>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key} className="font-semibold text-slate-900 dark:text-slate-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key}
          className="break-all bg-slate-100 px-1.5 py-0.5 font-mono-tabular text-[13px] text-slate-800 dark:bg-slate-800 dark:text-slate-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        const safeHref = href.startsWith('http://') || href.startsWith('https://') ? href : '#';
        parts.push(
          <a
            key={key}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="break-words text-blue-700 underline underline-offset-2 hover:text-blue-900 dark:text-blue-400"
          >
            {label}
          </a>
        );
      } else {
        parts.push(token);
      }
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

export function MarkdownView({ markdown, onWikiLinkClick }: MarkdownViewProps) {
  // Strip YAML frontmatter for clean reading
  const clean = markdown.replace(/^---[\s\S]*?---\n*/, '');
  const lines = clean.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];

  const flushList = (keyPrefix: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul
        key={`ul-${keyPrefix}`}
        className="my-3 list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed text-slate-700 dark:text-slate-300"
      >
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item, onWikiLinkClick)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trimEnd();

    if (line.startsWith('```')) {
      flushList(idx);
      if (inCodeBlock) {
        blocks.push(
          <pre
            key={`code-${idx}`}
            className="my-3 overflow-x-auto border border-slate-200 bg-slate-50 p-3 font-mono-tabular text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
          >
            <code>{codeLines.join('\n')}</code>
          </pre>
        );
        codeLines = [];
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      return;
    }

    if (inCodeBlock) {
      codeLines.push(rawLine);
      return;
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      listItems.push(line.slice(2).trim());
      return;
    }

    flushList(idx);

    if (!line.trim()) return;

    if (line === '---') {
      blocks.push(<hr key={`hr-${idx}`} className="my-4 border-slate-200 dark:border-slate-800" />);
    } else if (line.startsWith('### ')) {
      blocks.push(
        <h3
          key={`h3-${idx}`}
          className="mt-5 mb-2 text-base font-semibold text-slate-900 dark:text-slate-100"
        >
          {renderInline(line.slice(4), onWikiLinkClick)}
        </h3>
      );
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h2
          key={`h2-${idx}`}
          className="mt-6 mb-2 border-b border-slate-200 pb-1.5 text-lg font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100"
        >
          {renderInline(line.slice(3), onWikiLinkClick)}
        </h2>
      );
    } else if (line.startsWith('# ')) {
      blocks.push(
        <h1
          key={`h1-${idx}`}
          className="mb-3 text-2xl font-bold tracking-tight text-slate-950 dark:text-white"
        >
          {renderInline(line.slice(2), onWikiLinkClick)}
        </h1>
      );
    } else if (line.startsWith('> ')) {
      blocks.push(
        <blockquote
          key={`bq-${idx}`}
          className="my-3 border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
        >
          {renderInline(line.slice(2), onWikiLinkClick)}
        </blockquote>
      );
    } else {
      blocks.push(
        <p
          key={`p-${idx}`}
          className="my-2.5 max-w-[72ch] text-[15px] leading-[1.65] text-slate-700 dark:text-slate-300"
        >
          {renderInline(line, onWikiLinkClick)}
        </p>
      );
    }
  });

  flushList(lines.length);

  return <div className="min-w-0 space-y-1 break-words">{blocks}</div>;
}
