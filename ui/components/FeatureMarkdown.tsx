import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type ListKind = 'ul' | 'ol';

interface ListItemNode {
  content: string;
  extraLines: string[];
  children: ListBlockNode[];
}

interface ListBlockNode {
  type: 'list';
  kind: ListKind;
  items: ListItemNode[];
}

interface ParagraphBlockNode {
  type: 'paragraph';
  text: string;
}

interface HeadingBlockNode {
  type: 'heading';
  text: string;
}

interface CodeBlockNode {
  type: 'code';
  code: string;
}

type MarkdownBlockNode =
  | ListBlockNode
  | ParagraphBlockNode
  | HeadingBlockNode
  | CodeBlockNode;

interface ParsedLineInfo {
  raw: string;
  trimmed: string;
  indent: number;
  listKind: ListKind | null;
  listContent: string;
  headingText: string | null;
  isFence: boolean;
}

function getIndentWidth(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === ' ') count += 1;
    else if (ch === '\t') count += 2;
    else break;
  }
  return count;
}

function inspectLine(raw: string): ParsedLineInfo {
  const trimmed = raw.trim();
  const indent = getIndentWidth(raw);

  if (trimmed.startsWith('```')) {
    return {
      raw,
      trimmed,
      indent,
      listKind: null,
      listContent: '',
      headingText: null,
      isFence: true,
    };
  }

  const headingMatch = /^#{1,6}\s+(.*)$/.exec(trimmed);
  if (headingMatch) {
    return {
      raw,
      trimmed,
      indent,
      listKind: null,
      listContent: '',
      headingText: headingMatch[1].trim(),
      isFence: false,
    };
  }

  const ulMatch = /^[-*+]\s+(.*)$/.exec(trimmed);
  if (ulMatch) {
    return {
      raw,
      trimmed,
      indent,
      listKind: 'ul',
      listContent: ulMatch[1],
      headingText: null,
      isFence: false,
    };
  }

  const olMatch = /^\d+[.)]\s+(.*)$/.exec(trimmed);
  if (olMatch) {
    return {
      raw,
      trimmed,
      indent,
      listKind: 'ol',
      listContent: olMatch[1],
      headingText: null,
      isFence: false,
    };
  }

  return {
    raw,
    trimmed,
    indent,
    listKind: null,
    listContent: '',
    headingText: null,
    isFence: false,
  };
}

/**
 * Strip inline Markdown markers (`**bold**`, `` `code` ``, `[label](url)`)
 * for crisp single-line plain-text summary display on collapsed cards.
 */
export function stripInlineMarkdown(input: string): string {
  return input
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/^#{1,6}\s+/, '')
    .trim();
}

/**
 * Split single-line legacy semicolon strings (`；` or `;`) outside inline backticks.
 */
function splitLegacySemicolons(singleLine: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let inCode = false;

  for (let i = 0; i < singleLine.length; i++) {
    const ch = singleLine[i];
    if (ch === '`') {
      inCode = !inCode;
      buf += ch;
      continue;
    }
    if (!inCode && (ch === '；' || ch === ';')) {
      const cleaned = buf.trim();
      if (cleaned) parts.push(cleaned);
      buf = '';
      continue;
    }
    buf += ch;
  }

  const tail = buf.trim();
  if (tail) parts.push(tail);
  return parts;
}

/**
 * Extract a clean 1-line summary for collapsed feature cards / outline rows:
 * - Multi-line Markdown: first non-empty, non-heading line (stripped of `**` and `` ` ``).
 * - Legacy single-line semicolon string (`；` or `;`): first clause before semicolon.
 * - Single-line plain text: stripped single line.
 */
export function extractFeatureSummary(rawRule: string): string {
  const text = String(rawRule ?? '').trim();
  if (!text) return '';

  const lines = text.split(/\r?\n/);
  if (lines.length > 1) {
    let candidate = '';
    let inFence = false;
    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith('```')) {
        inFence = !inFence;
        continue;
      }
      if (inFence || !t) continue;
      if (t.startsWith('#')) continue;
      candidate = t;
      break;
    }
    if (!candidate) {
      candidate = lines.find((l) => l.trim().length > 0)?.trim() || '';
    }
    return stripInlineMarkdown(candidate);
  }

  const clauses = splitLegacySemicolons(text);
  if (clauses.length > 1) {
    return stripInlineMarkdown(clauses[0]);
  }
  return stripInlineMarkdown(text);
}

/**
 * Pure React JSX inline Markdown renderer (`**bold**` and `` `code` `` capsules).
 * Zero `dangerouslySetInnerHTML` — immune to XSS.
 */
function renderInlineMarkdown(text: string, keyPrefix = 'in'): ReactNode[] {
  if (!text) return [];

  const nodes: ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let seq = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    seq += 1;
    const key = `${keyPrefix}-${seq}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      const codeInner = token.slice(1, -1);
      nodes.push(
        <code
          className="rounded-[4px] bg-foreground/[0.07] px-[5px] py-[1px] font-mono text-[12px] text-foreground break-words"
          key={key}
        >
          {codeInner}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      const boldInner = token.slice(2, -2);
      nodes.push(
        <strong className="font-semibold text-foreground" key={key}>
          {renderInlineMarkdown(boldInner, key)}
        </strong>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function findNextNonEmptyIndex(lines: ParsedLineInfo[], fromIdx: number): number {
  for (let i = fromIdx; i < lines.length; i++) {
    if (lines[i].trimmed.length > 0) return i;
  }
  return -1;
}

function parseListBlock(
  lines: ParsedLineInfo[],
  startIdx: number,
  depth = 0
): { node: ListBlockNode; nextIdx: number } {
  const first = lines[startIdx];
  const baseIndent = first.indent;
  const listKind: ListKind = first.listKind || 'ul';
  const items: ListItemNode[] = [];
  let idx = startIdx;

  while (idx < lines.length) {
    const cur = lines[idx];

    if (!cur.trimmed) {
      const nextNonEmpty = findNextNonEmptyIndex(lines, idx + 1);
      if (nextNonEmpty === -1) {
        idx = lines.length;
        break;
      }
      const peek = lines[nextNonEmpty];
      if (peek.isFence || peek.headingText !== null) {
        break;
      }
      const continuesSameList =
        peek.listKind === listKind && Math.abs(peek.indent - baseIndent) <= 1;
      const continuesSubItem =
        items.length > 0 && peek.indent > baseIndent + 1;
      if (continuesSameList || continuesSubItem) {
        idx = nextNonEmpty;
        continue;
      }
      break;
    }

    if (cur.isFence || cur.headingText !== null) {
      break;
    }

    // Sublist with deeper indentation under the current list item
    if (cur.listKind !== null && cur.indent > baseIndent + 1 && items.length > 0 && depth < 5) {
      const sub = parseListBlock(lines, idx, depth + 1);
      items[items.length - 1].children.push(sub.node);
      idx = sub.nextIdx;
      continue;
    }

    // Sibling item in the current list
    if (cur.listKind === listKind && Math.abs(cur.indent - baseIndent) <= 1) {
      items.push({
        content: cur.listContent,
        extraLines: [],
        children: [],
      });
      idx += 1;
      continue;
    }

    // Different list type at same or outer indentation -> close current list
    if (cur.listKind !== null) {
      break;
    }

    // Indented continuation text belonging to the active list item
    if (cur.indent > baseIndent && items.length > 0) {
      items[items.length - 1].extraLines.push(cur.trimmed);
      idx += 1;
      continue;
    }

    break;
  }

  return {
    node: {
      type: 'list',
      kind: listKind,
      items,
    },
    nextIdx: idx,
  };
}

function parseMarkdownBlocks(rawRule: string): {
  blocks: MarkdownBlockNode[];
  isLegacySemicolon: boolean;
} {
  const text = String(rawRule ?? '').trim();
  if (!text) {
    return { blocks: [], isLegacySemicolon: false };
  }

  const rawLines = text.split(/\r?\n/);

  // Single-line legacy semicolon compatibility (`；` or `;` -> clean bullet list)
  if (rawLines.length === 1) {
    const clauses = splitLegacySemicolons(text);
    if (clauses.length > 1) {
      return {
        blocks: [
          {
            type: 'list',
            kind: 'ul',
            items: clauses.map((c) => ({
              content: c,
              extraLines: [],
              children: [],
            })),
          },
        ],
        isLegacySemicolon: true,
      };
    }
  }

  const parsedLines = rawLines.map(inspectLine);
  const blocks: MarkdownBlockNode[] = [];
  let idx = 0;

  while (idx < parsedLines.length) {
    const cur = parsedLines[idx];
    if (!cur.trimmed) {
      idx += 1;
      continue;
    }

    if (cur.isFence) {
      const codeLines: string[] = [];
      idx += 1;
      while (idx < parsedLines.length && !parsedLines[idx].isFence) {
        codeLines.push(parsedLines[idx].raw);
        idx += 1;
      }
      if (idx < parsedLines.length && parsedLines[idx].isFence) {
        idx += 1;
      }
      blocks.push({
        type: 'code',
        code: codeLines.join('\n'),
      });
      continue;
    }

    if (cur.headingText !== null) {
      blocks.push({
        type: 'heading',
        text: cur.headingText,
      });
      idx += 1;
      continue;
    }

    if (cur.listKind !== null) {
      const { node, nextIdx } = parseListBlock(parsedLines, idx, 0);
      blocks.push(node);
      idx = nextIdx;
      continue;
    }

    blocks.push({
      type: 'paragraph',
      text: cur.trimmed,
    });
    idx += 1;
  }

  return { blocks, isLegacySemicolon: false };
}

function renderListBlock(
  list: ListBlockNode,
  keyPrefix: string,
  isNested = false,
  editorial = false
): ReactNode {
  const ListTag = list.kind === 'ol' ? 'ol' : 'ul';
  return (
    <ListTag
      className={cn(
        'm-0',
        editorial
          ? 'space-y-1.5 text-foreground/88 leading-[1.72]'
          : 'space-y-1 text-muted-foreground',
        list.kind === 'ol' ? 'list-decimal pl-5' : 'list-disc pl-[18px]',
        isNested && 'mt-1'
      )}
      key={keyPrefix}
    >
      {list.items.map((item, itemIdx) => {
        const itemKey = `${keyPrefix}-li-${itemIdx}`;
        return (
          <li className="leading-relaxed break-words" key={itemKey}>
            <span>{renderInlineMarkdown(item.content, itemKey)}</span>
            {item.extraLines.map((extra, exIdx) => (
              <div
                className={cn(
                  'mt-0.5 leading-relaxed break-words',
                  editorial ? 'text-foreground/85' : 'text-muted-foreground'
                )}
                key={`${itemKey}-ex-${exIdx}`}
              >
                {renderInlineMarkdown(extra, `${itemKey}-ex-${exIdx}`)}
              </div>
            ))}
            {item.children.map((sub, subIdx) =>
              renderListBlock(sub, `${itemKey}-sub-${subIdx}`, true, editorial)
            )}
          </li>
        );
      })}
    </ListTag>
  );
}

export interface FeatureMarkdownProps {
  text: string;
  className?: string;
  emptyPlaceholder?: string;
  variant?: 'compact' | 'editorial';
}

export function FeatureMarkdown({
  text,
  className,
  emptyPlaceholder = '（未填写需求与验收说明）',
  variant = 'compact',
}: FeatureMarkdownProps) {
  const { blocks, isLegacySemicolon } = parseMarkdownBlocks(text);
  const editorial = variant === 'editorial';

  if (blocks.length === 0) {
    return (
      <div className={cn('text-muted-foreground/75 text-xs', className)}>
        {emptyPlaceholder}
      </div>
    );
  }

  let seenLeadParagraph = false;

  return (
    <div
      className={cn(
        'spec-feature-md flex min-w-0 flex-col break-words',
        editorial
          ? 'gap-2 text-[13.5px] leading-[1.74] text-foreground/88'
          : 'gap-1.5 text-xs leading-relaxed',
        className
      )}
      data-legacy-semicolon={isLegacySemicolon ? 'true' : undefined}
    >
      {blocks.map((block, idx) => {
        const key = `md-b-${idx}`;
        if (block.type === 'heading') {
          return (
            <div
              className={cn(
                'font-semibold text-foreground leading-snug break-words',
                editorial && idx > 0 && 'mt-2.5 text-[13.5px]'
              )}
              key={key}
            >
              {renderInlineMarkdown(block.text, key)}
            </div>
          );
        }

        if (block.type === 'paragraph') {
          const isLead = !seenLeadParagraph && idx === 0;
          if (isLead) seenLeadParagraph = true;
          return (
            <p
              className={cn(
                'm-0 break-words',
                editorial
                  ? isLead
                    ? 'text-muted-foreground text-[13px] leading-relaxed'
                    : 'text-foreground/88 leading-[1.74]'
                  : isLead
                    ? 'text-foreground leading-relaxed'
                    : 'text-muted-foreground leading-relaxed'
              )}
              key={key}
            >
              {renderInlineMarkdown(block.text, key)}
            </p>
          );
        }

        if (block.type === 'code') {
          return (
            <pre
              className="m-0 overflow-x-auto rounded-md border bg-background/80 p-2.5 font-mono text-[12px] text-foreground leading-relaxed whitespace-pre-wrap break-words"
              key={key}
            >
              <code>{block.code}</code>
            </pre>
          );
        }

        return renderListBlock(block, key, false, editorial);
      })}
    </div>
  );
}
