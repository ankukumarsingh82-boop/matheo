import { Fragment, useMemo } from 'react';
import { cn } from '@/lib/utils';
import MathText from './MathText';

type TutorMarkdownProps = {
  text: string;
  className?: string;
};

type MarkdownBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'ordered-list'; items: string[] }
  | { type: 'unordered-list'; items: string[] };

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const ORDERED_ITEM_RE = /^\d+\.\s+(.*)$/;
const UNORDERED_ITEM_RE = /^[-*]\s+(.*)$/;
const BOLD_RE = /(\*\*[^*]+\*\*)/g;

export default function TutorMarkdown({ text, className }: TutorMarkdownProps) {
  const blocks = useMemo(() => parseTutorMarkdown(text), [text]);

  return (
    <div className={cn('app-tutor-markdown', className)}>
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          const HeadingTag = block.level <= 2 ? 'h3' : 'h4';
          return (
            <HeadingTag key={`${block.type}-${index}`} className="app-tutor-markdown__heading">
              {renderInline(block.text)}
            </HeadingTag>
          );
        }

        if (block.type === 'ordered-list') {
          return (
            <ol key={`${block.type}-${index}`} className="app-tutor-markdown__list app-tutor-markdown__list--ordered">
              {block.items.map((item, itemIndex) => (
                <li key={`${item}-${itemIndex}`}>{renderInline(item)}</li>
              ))}
            </ol>
          );
        }

        if (block.type === 'unordered-list') {
          return (
            <ul key={`${block.type}-${index}`} className="app-tutor-markdown__list app-tutor-markdown__list--unordered">
              {block.items.map((item, itemIndex) => (
                <li key={`${item}-${itemIndex}`}>{renderInline(item)}</li>
              ))}
            </ul>
          );
        }

        return (
          <p key={`${block.type}-${index}`} className="app-tutor-markdown__paragraph">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}

function renderInline(text: string) {
  return text.split(BOLD_RE).filter(Boolean).map((segment, index) => {
    if (segment.startsWith('**') && segment.endsWith('**')) {
      return (
        <strong key={`${segment}-${index}`}>
          <MathText mode="llm-math" text={segment.slice(2, -2)} />
        </strong>
      );
    }

    return (
      <Fragment key={`${segment}-${index}`}>
        <MathText mode="llm-math" text={segment} />
      </Fragment>
    );
  });
}

function parseTutorMarkdown(text: string): MarkdownBlock[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }

    const heading = line.match(HEADING_RE);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        text: heading[2].trim(),
      });
      index += 1;
      continue;
    }

    if (ORDERED_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const currentLine = lines[index].trim();
        const itemMatch = currentLine.match(ORDERED_ITEM_RE);
        if (!itemMatch) break;
        items.push(itemMatch[1].trim());
        index += 1;
      }
      blocks.push({ type: 'ordered-list', items });
      continue;
    }

    if (UNORDERED_ITEM_RE.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const currentLine = lines[index].trim();
        const itemMatch = currentLine.match(UNORDERED_ITEM_RE);
        if (!itemMatch) break;
        items.push(itemMatch[1].trim());
        index += 1;
      }
      blocks.push({ type: 'unordered-list', items });
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const currentLine = lines[index].trim();
      if (!currentLine || HEADING_RE.test(currentLine) || ORDERED_ITEM_RE.test(currentLine) || UNORDERED_ITEM_RE.test(currentLine)) {
        break;
      }
      paragraphLines.push(currentLine);
      index += 1;
    }
    blocks.push({ type: 'paragraph', text: paragraphLines.join(' ') });
  }

  return blocks;
}
