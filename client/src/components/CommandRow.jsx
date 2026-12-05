import { useEffect, useMemo, useRef, useState } from "react";
import {
  PLACEHOLDER_RE,
  extractPlaceholders,
  highlightSegments,
  resolveCommand,
} from "../utils/cheatsheet";
import { CommandForm } from "./CommandForms";

function HighlightedText({ text, query }) {
  const segments = useMemo(() => highlightSegments(text, query), [text, query]);
  return segments.map((seg, idx) =>
    seg.match ? (
      <mark key={idx} className="hl">{seg.text}</mark>
    ) : (
      <span key={idx}>{seg.text}</span>
    )
  );
}

function CommandTokens({ cmd, varValues, query, onVarClick }) {
  const parts = [];
  let lastIndex = 0;

  for (const match of cmd.matchAll(PLACEHOLDER_RE)) {
    const start = match.index;
    if (start > lastIndex) {
      const plain = cmd.slice(lastIndex, start);
      parts.push({ type: "text", value: plain });
    }
    const name = match[1];
    parts.push({ type: "var", name, raw: match[0] });
    lastIndex = start + match[0].length;
  }
  if (lastIndex < cmd.length) {
    parts.push({ type: "text", value: cmd.slice(lastIndex) });
  }

  return parts.map((part, idx) => {
    if (part.type === "text") {
      return <HighlightedText key={idx} text={part.value} query={query} />;
    }
    const filled = varValues[part.name]?.trim();
    return (
      <button
        key={idx}
        type="button"
        className={`cmd-var ${filled ? "filled" : ""}`}
        onClick={() => onVarClick(part.name)}
        title={`Nhấn để điền giá trị cho <${part.name}>`}
      >
        {filled || part.raw}
      </button>
    );
  });
}

export function CommandRow({
  item,
  catId,
  showCategory,
  highlightQuery = "",
  isSelected = false,
  externalCopied = false,
  onEdit,
  onDelete,
  onTogglePin,
  onCopySuccess,
}) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [varsOpen, setVarsOpen] = useState(false);
  const [varValues, setVarValues] = useState({});
  const [focusVar, setFocusVar] = useState(null);
  const rowRef = useRef(null);
  const varInputRefs = useRef({});

  const placeholders = useMemo(() => extractPlaceholders(item.cmd), [item.cmd]);
  const finalCommand = useMemo(
    () => resolveCommand(item.cmd, varValues),
    [item.cmd, varValues]
  );

  useEffect(() => {
    if (isSelected) {
      rowRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [isSelected]);

  useEffect(() => {
    if (varsOpen && focusVar && varInputRefs.current[focusVar]) {
      varInputRefs.current[focusVar].focus();
      setFocusVar(null);
    }
  }, [varsOpen, focusVar]);

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(finalCommand);
      setCopied(true);
      onCopySuccess?.(finalCommand);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  function openVarEditor(varName) {
    setVarsOpen(true);
    setFocusVar(varName || placeholders[0] || null);
  }

  if (editing) {
    return (
      <div className="cmd-row" ref={rowRef}>
        <CommandForm
          initial={item}
          onSave={(vals) => {
            onEdit(catId, item.uid, vals);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  const showCopied = copied || externalCopied;
  const filledCount = placeholders.filter((p) => varValues[p]?.trim()).length;

  return (
    <div className={`cmd-row ${isSelected ? "selected" : ""}`} ref={rowRef}>
      <div className="cmd-line">
        <span className="prompt-char">$</span>
        <code className="cmd-text">
          <CommandTokens
            cmd={item.cmd}
            varValues={varValues}
            query={highlightQuery}
            onVarClick={openVarEditor}
          />
        </code>
        <span className="row-actions">
          <button
            type="button"
            className={`pin-btn ${item.pinned ? "pinned" : ""}`}
            onClick={() => onTogglePin(catId, item.uid)}
            aria-label={item.pinned ? "Bỏ ghim lệnh" : "Ghim lệnh"}
            title={item.pinned ? "Bỏ ghim khỏi mục Đã ghim" : "Ghim lệnh hay dùng"}
          >
            {item.pinned ? "★" : "☆"}
          </button>
          {placeholders.length > 0 && (
            <button
              type="button"
              className={`icon-btn var-toggle ${varsOpen || filledCount > 0 ? "active" : ""}`}
              onClick={() => setVarsOpen((v) => !v)}
              title="Điền giá trị cho biến trong lệnh"
            >
              {filledCount > 0 ? `{${filledCount}/${placeholders.length}}` : "{biến}"}
            </button>
          )}
          <button
            type="button"
            className={`copy-btn ${showCopied ? "copied" : ""}`}
            onClick={copyCommand}
            aria-label="Sao chép lệnh"
          >
            {showCopied ? "✓ Đã chép" : "Sao chép"}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setEditing(true)}
            aria-label="Sửa lệnh"
          >
            Sửa
          </button>
          <button
            type="button"
            className="icon-btn danger"
            onClick={() => {
              if (window.confirm(`Xoá lệnh này?\n\n${item.cmd}`)) onDelete(catId, item.uid);
            }}
            aria-label="Xoá lệnh"
          >
            Xoá
          </button>
        </span>
      </div>

      {varsOpen && placeholders.length > 0 && (
        <div className="var-panel">
          {placeholders.map((name) => (
            <label key={name} className="var-field">
              <span className="var-label">{`<${name}>`}</span>
              <input
                ref={(el) => {
                  varInputRefs.current[name] = el;
                }}
                className="var-input"
                value={varValues[name] || ""}
                onChange={(e) =>
                  setVarValues((prev) => ({ ...prev, [name]: e.target.value }))
                }
                placeholder={name}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    copyCommand();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setVarsOpen(false);
                  }
                }}
              />
            </label>
          ))}
          {filledCount > 0 && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setVarValues({})}
              title="Xoá các giá trị đã điền"
            >
              Xoá biến
            </button>
          )}
        </div>
      )}

      <p className="cmd-desc">
        {showCategory && (
          <span className="cmd-tag">
            {item.icon} {item.category}
          </span>
        )}
        <HighlightedText text={item.desc} query={highlightQuery} />
      </p>
    </div>
  );
}
