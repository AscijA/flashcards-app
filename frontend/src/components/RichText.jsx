import { Fragment, useState } from "react";

// Matches {{c1::term::hint}} or {{term}}
const CLOZE_RE = /\{\{(?:c\d+::)?([^}:]+?)(?:::([^}]+?))?\}\}/g;

export function hasCloze(text) {
  return Boolean(text && /\{\{[^}]+\}\}/.test(text));
}

function renderInline(text, { clozeMode, revealedSet, onToggleCloze, keyPrefix }) {
  // Split first by cloze markers, then inline markdown (**bold**, *italic*, `code`)
  const segments = [];
  let last = 0;
  let cIdx = 0;
  CLOZE_RE.lastIndex = 0;
  let m;
  while ((m = CLOZE_RE.exec(text)) !== null) {
    if (m.index > last) segments.push({ type: "text", val: text.slice(last, m.index) });
    segments.push({ type: "cloze", term: m[1], hint: m[2] || "", id: `${keyPrefix}-c${cIdx++}` });
    last = m.index + m[0].length;
  }
  if (last < text.length) segments.push({ type: "text", val: text.slice(last) });

  return segments.map((seg, si) => {
    if (seg.type === "cloze") {
      if (clozeMode === "reveal" || revealedSet?.has(seg.id)) {
        return <span key={seg.id} className="cloze-revealed">{seg.term}</span>;
      }
      return (
        <button
          key={seg.id}
          type="button"
          className="cloze-blank"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCloze?.(seg.id);
          }}
          title="Dodirni da otkriješ"
        >
          {seg.hint ? `[${seg.hint}]` : "[…]"}
        </button>
      );
    }

    // Safe inline markdown: **bold**, *italic*, `code`
    const tokens = seg.val.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
    return (
      <Fragment key={`${keyPrefix}-t${si}`}>
        {tokens.map((tok, ti) => {
          if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
            return <strong key={ti}>{tok.slice(2, -2)}</strong>;
          }
          if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
            return <em key={ti}>{tok.slice(1, -1)}</em>;
          }
          if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
            return <code key={ti}>{tok.slice(1, -1)}</code>;
          }
          return <Fragment key={ti}>{tok}</Fragment>;
        })}
      </Fragment>
    );
  });
}

export default function RichText({ text, clozeMode = "reveal", className = "" }) {
  const [revealed, setRevealed] = useState(() => new Set());
  if (!text) return null;

  const toggleCloze = (id) => {
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const lines = String(text).split(/\r?\n/);
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown table block (| a | b |)
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const tableLines = [];
      while (i < lines.length && lines[i].trim().startsWith("|") && lines[i].trim().endsWith("|")) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const rows = tableLines
        .filter((l) => !/^\|[\s:-]+\|$/.test(l.replace(/\|/g, "|").replace(/\s+/g, "")))
        .map((l) =>
          l
            .slice(1, -1)
            .split("|")
            .map((cell) => cell.trim())
        );
      if (rows.length) {
        blocks.push({ type: "table", rows });
      }
      continue;
    }

    // Bullet list block
    if (/^[-•*]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-•*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-•*]\s+/, ""));
        i++;
      }
      blocks.push({ type: "list", items });
      continue;
    }

    blocks.push({ type: "p", text: line });
    i++;
  }

  return (
    <div className={`rich-content ${className}`.trim()}>
      {blocks.map((b, bi) => {
        if (b.type === "list") {
          return (
            <ul key={bi}>
              {b.items.map((item, ii) => (
                <li key={ii}>
                  {renderInline(item, { clozeMode, revealedSet: revealed, onToggleCloze: toggleCloze, keyPrefix: `b${bi}i${ii}` })}
                </li>
              ))}
            </ul>
          );
        }
        if (b.type === "table") {
          const [header, ...bodyRows] = b.rows;
          return (
            <div className="rich-table-wrap" key={bi}>
              <table className="rich-table">
                <thead>
                  <tr>
                    {header.map((cell, ci) => (
                      <th key={ci}>{renderInline(cell, { clozeMode, revealedSet: revealed, onToggleCloze: toggleCloze, keyPrefix: `b${bi}h${ci}` })}</th>
                    ))}
                  </tr>
                </thead>
                {bodyRows.length > 0 && (
                  <tbody>
                    {bodyRows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci}>{renderInline(cell, { clozeMode, revealedSet: revealed, onToggleCloze: toggleCloze, keyPrefix: `b${bi}r${ri}c${ci}` })}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                )}
              </table>
            </div>
          );
        }
        return (
          <p key={bi}>
            {renderInline(b.text, { clozeMode, revealedSet: revealed, onToggleCloze: toggleCloze, keyPrefix: `b${bi}` })}
          </p>
        );
      })}
    </div>
  );
}
