"use client";

import React from "react";

const INLINE_TOKEN_RE =
  /(\*\*[^\n]+?\*\*|(?<!\*)\*[^\s*\n](?:[^*\n]*?[^\s*\n])?\*(?!\*)|`[^`\n]+?`|(?<![A-Za-z0-9._%+-])@[A-Za-z][A-Za-z0-9_-]{1,30}(?:\s+\([A-Za-z0-9 &_-]{1,24}\))?)/g;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const BULLET_RE = /^\s*[-*•]\s+(.+)$/;
const ORDERED_RE = /^\s*\d+[.)]\s+(.+)$/;
const HR_RE = /^\s*(?:---+|___+|\*\*\*+)\s*$/;

function renderInline(line: string, allowBold = true): React.ReactNode[] {
  const parts = line.split(INLINE_TOKEN_RE);
  return parts.map((part, partIndex) => {
    if (!part) return null;
    if (allowBold && part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={partIndex}>{renderInline(part.slice(2, -2), false)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={partIndex}>{renderInline(part.slice(1, -1), allowBold)}</em>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={partIndex} className="msg-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("@") && part.length > 1) {
      return (
        <span key={partIndex} className="msg-mention">
          {part.slice(1)}
        </span>
      );
    }
    return <React.Fragment key={partIndex}>{part}</React.Fragment>;
  });
}

/**
 * Renders chat messages with clean paragraph, list, heading, and inline formatting:
 * - Paragraphs separated with clean spacing
 * - Bullet (- / *) and numbered (1.) lists
 * - #, ##, ###, #### headings without # markers
 * - **bold**, *italic*, `code`, and glassy @mention badges without @
 */
export function FormattedMessage({ text }: { text: string }) {
  if (!text) return null;

  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      blocks.push(<hr key={`hr-${i}`} className="msg-hr" />);
      i += 1;
      continue;
    }

    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      blocks.push(
        <div key={`h-${i}`} className={`msg-heading msg-heading-${headingMatch[1].length}`}>
          {renderInline(headingMatch[2])}
        </div>,
      );
      i += 1;
      continue;
    }

    if (BULLET_RE.test(line)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && BULLET_RE.test(lines[i])) {
        items.push(lines[i].replace(BULLET_RE, "$1"));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${start}`} className="msg-list">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (ORDERED_RE.test(line)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && ORDERED_RE.test(lines[i])) {
        items.push(lines[i].replace(ORDERED_RE, "$1"));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${start}`} className="msg-list msg-list-ordered">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    const start = i;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !HR_RE.test(lines[i]) &&
      !HEADING_RE.test(lines[i]) &&
      !BULLET_RE.test(lines[i]) &&
      !ORDERED_RE.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    blocks.push(
      <p key={`p-${start}`} className="msg-p">
        {paraLines.map((pLine, idx) => (
          <React.Fragment key={idx}>
            {renderInline(pLine)}
            {idx < paraLines.length - 1 ? <br /> : null}
          </React.Fragment>
        ))}
      </p>,
    );
  }

  return <div className="msg-formatted">{blocks}</div>;
}
