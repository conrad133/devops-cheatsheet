import { useEffect, useRef, useState } from "react";
import { extractPlaceholders } from "../utils/cheatsheet";

const ICON_PRESETS = ["📦", "☁️", "🛡️", "🗄️", "📊", "🔧", "🚀", "🌐", "⚙️", "🔥", "⎈"];

// Form dùng chung cho cả thêm mới và sửa lệnh (hỗ trợ cả lệnh 1 dòng và script nhiều dòng)
export function CommandForm({ initial, onSave, onCancel }) {
  const [cmd, setCmd] = useState(initial?.cmd || "");
  const [desc, setDesc] = useState(initial?.desc || "");
  const cmdRef = useRef(null);

  useEffect(() => {
    cmdRef.current?.focus();
  }, []);

  const detectedVars = extractPlaceholders(cmd);
  const lineCount = Math.min(8, Math.max(1, cmd.split("\n").length));

  function submit() {
    if (!cmd.trim()) return;
    onSave({ cmd: cmd.trim(), desc: desc.trim() || "(chưa có mô tả)" });
  }

  function handleCmdKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  }

  function handleDescKeyDown(e) {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  }

  return (
    <div className="cmd-form">
      <textarea
        ref={cmdRef}
        rows={lineCount}
        className="form-input mono cmd-textarea"
        value={cmd}
        onChange={(e) => setCmd(e.target.value)}
        placeholder="Lệnh hoặc script (Shift+Enter để xuống dòng), vd: kubectl logs -f <pod-name> -n <namespace>"
        onKeyDown={handleCmdKeyDown}
      />
      <p className="form-hint">
        {detectedVars.length > 0 ? (
          <>
            Biến động:{" "}
            {detectedVars.map((v) => (
              <code key={v} className="hint-var">{`<${v}>`}</code>
            ))}
            {" · "}
          </>
        ) : null}
        <span>Nhấn <kbd>Enter</kbd> để lưu, <kbd>Shift</kbd>+<kbd>Enter</kbd> để xuống dòng nhiều lệnh.</span>
      </p>
      <input
        className="form-input"
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        placeholder="Mô tả lệnh làm gì"
        onKeyDown={handleDescKeyDown}
      />
      <div className="form-actions">
        <button type="button" className="btn primary" onClick={submit}>Lưu</button>
        <button type="button" className="btn" onClick={onCancel}>Huỷ</button>
      </div>
    </div>
  );
}

// Form thêm hoặc chỉnh sửa danh mục (category)
export function CategoryForm({ initial, onSave, onCancel }) {
  const [icon, setIcon] = useState(initial?.icon || "📦");
  const [name, setName] = useState(initial?.name || "");
  const [description, setDescription] = useState(initial?.description || "");
  const nameRef = useRef(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  function submit() {
    if (!name.trim()) return;
    onSave({
      icon: icon.trim() || "📁",
      name: name.trim(),
      description: description.trim() || `Các lệnh thường dùng cho ${name.trim()}.`,
    });
  }

  function handleKeyDown(e) {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  }

  return (
    <div className="cmd-form category-form">
      <div className="cat-form-row">
        <input
          className="form-input icon-input"
          value={icon}
          onChange={(e) => setIcon(e.target.value)}
          maxLength={8}
          aria-label="Biểu tượng danh mục"
          title="Biểu tượng (emoji)"
          onKeyDown={handleKeyDown}
        />
        <input
          ref={nameRef}
          className="form-input"
          style={{ flex: 1 }}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Tên danh mục, vd: AWS CLI, PostgreSQL, Prometheus..."
          maxLength={80}
          onKeyDown={handleKeyDown}
        />
      </div>
      <div className="icon-presets" aria-label="Chọn nhanh biểu tượng">
        {ICON_PRESETS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className={`emoji-btn ${icon === emoji ? "active" : ""}`}
            onClick={() => setIcon(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
      <input
        className="form-input"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Mô tả ngắn gọn về danh mục này"
        maxLength={300}
        onKeyDown={handleKeyDown}
      />
      <div className="form-actions">
        <button type="button" className="btn primary" onClick={submit}>
          {initial ? "Lưu danh mục" : "Tạo danh mục"}
        </button>
        <button type="button" className="btn" onClick={onCancel}>Huỷ</button>
      </div>
    </div>
  );
}
