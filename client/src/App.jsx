import { useEffect, useMemo, useRef, useState } from "react";
import { CategoryForm, CommandForm } from "./components/CommandForms";
import { CommandRow } from "./components/CommandRow";
import {
  makeId,
  searchCommands,
  slugifyCategoryId,
  validateImportData,
  withIds,
} from "./utils/cheatsheet";

const STORAGE_KEY = "devops-cheatsheet-data-v1";
const PINNED_TAB = "__pinned__";

function loadLocal() {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

function useDebounce(value, delay = 150) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function App() {
  const [data, setData] = useState(null);
  const [active, setActive] = useState(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [addingCategory, setAddingCategory] = useState(false);
  const [editingCategory, setEditingCategory] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copiedUid, setCopiedUid] = useState(null);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);
  const [desktop, setDesktop] = useState(false);

  const desktopRef = useRef(false);
  const saveQueue = useRef(Promise.resolve());
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const debouncedQuery = useDebounce(query);

  function flashNotice(msg) {
    setNotice(msg);
    clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 2800);
  }

  async function api(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) throw new Error((await response.json()).error || "Không lưu được dữ liệu");
    return response.json();
  }

  // Desktop chuyển dữ liệu cũ từ localStorage vào SQLite đúng một lần.
  // Bản web tiếp tục dùng localStorage như trước.
  useEffect(() => {
    async function load() {
      try {
        const health = await api("/api/health");
        if (health.desktop) {
          desktopRef.current = true;
          setDesktop(true);
          const current = await api("/api/migrate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ local: loadLocal() }),
          });
          localStorage.removeItem(STORAGE_KEY);
          setData(current);
          setActive(current.categories[0]?.id || null);
        } else {
          const local = loadLocal();
          const current = local?.categories?.length ? withIds(local) : withIds(await api("/api/all"));
          setData(current);
          setActive(current.categories[0]?.id || null);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
        }
      } catch (e) {
        setError(`Không tải được dữ liệu: ${e.message}`);
      }
    }
    load();
  }, []);

  // Mọi thay đổi đều lưu lại ngay
  function save(next) {
    setData(next);
    setError(null);
    if (desktopRef.current) {
      saveQueue.current = saveQueue.current
        .then(() =>
          api("/api/all", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
          })
        )
        .catch((e) => setError(`Không lưu được thay đổi: ${e.message}`));
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}
    }
  }

  function addCommand(catId, vals) {
    save({
      categories: data.categories.map((c) =>
        c.id === catId ? { ...c, commands: [{ ...vals, uid: makeId() }, ...c.commands] } : c
      ),
    });
    flashNotice("Đã thêm lệnh mới");
  }

  function editCommand(catId, uid, vals) {
    save({
      categories: data.categories.map((c) =>
        c.id !== catId
          ? c
          : { ...c, commands: c.commands.map((k) => (k.uid === uid ? { ...k, ...vals } : k)) }
      ),
    });
    flashNotice("Đã cập nhật lệnh");
  }

  function deleteCommand(catId, uid) {
    save({
      categories: data.categories.map((c) =>
        c.id !== catId ? c : { ...c, commands: c.commands.filter((k) => k.uid !== uid) }
      ),
    });
    flashNotice("Đã xoá lệnh");
  }

  function togglePin(catId, uid) {
    let nowPinned = false;
    const next = {
      categories: data.categories.map((c) =>
        c.id !== catId
          ? c
          : {
              ...c,
              commands: c.commands.map((k) => {
                if (k.uid !== uid) return k;
                nowPinned = !k.pinned;
                const updated = { ...k };
                if (nowPinned) updated.pinned = true;
                else delete updated.pinned;
                return updated;
              }),
            }
      ),
    };
    save(next);
    flashNotice(nowPinned ? "★ Đã ghim lệnh" : "Đã bỏ ghim lệnh");
  }

  function addCategory(vals) {
    const id = slugifyCategoryId(
      vals.name,
      data.categories.map((c) => c.id)
    );
    const newCat = { id, ...vals, commands: [] };
    save({ categories: [...data.categories, newCat] });
    setAddingCategory(false);
    setActive(id);
    setAdding(true);
    flashNotice(`Đã tạo danh mục "${vals.name}"`);
  }

  function updateCategory(catId, vals) {
    save({
      categories: data.categories.map((c) => (c.id === catId ? { ...c, ...vals } : c)),
    });
    setEditingCategory(false);
    flashNotice(`Đã cập nhật danh mục "${vals.name}"`);
  }

  function deleteCategory(cat) {
    if (data.categories.length <= 1) {
      setError("Cần giữ lại ít nhất 1 danh mục.");
      return;
    }
    const msg = cat.commands.length
      ? `Xoá danh mục "${cat.name}" cùng ${cat.commands.length} lệnh bên trong?`
      : `Xoá danh mục "${cat.name}"?`;
    if (!window.confirm(msg)) return;
    const remaining = data.categories.filter((c) => c.id !== cat.id);
    save({ categories: remaining });
    setEditingCategory(false);
    if (active === cat.id) setActive(remaining[0]?.id || null);
    flashNotice(`Đã xoá danh mục "${cat.name}"`);
  }

  function exportJson() {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "devops-cheatsheet.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    flashNotice("Đã xuất file devops-cheatsheet.json");
  }

  async function handleImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validated = validateImportData(parsed);
      const cmdCount = validated.categories.reduce((s, c) => s + c.commands.length, 0);
      if (
        !window.confirm(
          `Nhập dữ liệu từ "${file.name}"?\nGồm ${validated.categories.length} danh mục (${cmdCount} lệnh). Dữ liệu hiện tại sẽ được thay thế.`
        )
      ) {
        return;
      }
      save(validated);
      setActive(validated.categories[0]?.id || null);
      setQuery("");
      flashNotice(`Đã nhập ${validated.categories.length} danh mục (${cmdCount} lệnh)`);
    } catch (err) {
      setError(`Không nhập được file JSON: ${err.message}`);
    }
  }

  async function resetAll() {
    if (!window.confirm("Khôi phục dữ liệu gốc? Mọi lệnh bạn đã thêm/sửa/xoá sẽ mất.")) return;
    if (desktopRef.current) {
      await saveQueue.current;
      try {
        const fresh = await api("/api/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        setData(fresh);
        setActive(fresh.categories[0]?.id || null);
        setError(null);
        flashNotice("Đã khôi phục dữ liệu gốc");
      } catch (e) {
        setError(`Không khôi phục được dữ liệu: ${e.message}`);
      }
      return;
    }
    localStorage.removeItem(STORAGE_KEY);
    fetch("/api/all")
      .then((r) => r.json())
      .then((raw) => {
        const seeded = withIds(raw);
        save(seeded);
        setActive(seeded.categories[0]?.id || null);
        flashNotice("Đã khôi phục dữ liệu gốc");
      })
      .catch(() => setError("Không tải được dữ liệu gốc từ server."));
  }

  async function backup() {
    await saveQueue.current;
    try {
      const response = await fetch("/api/backup");
      if (!response.ok) throw new Error("Không tạo được bản sao");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "devops-cheatsheet-backup.db";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      flashNotice("Đã tải bản sao SQLite (.db)");
    } catch (e) {
      setError(`Không sao lưu được: ${e.message}`);
    }
  }

  const pinnedCommands = useMemo(() => {
    if (!data) return [];
    const out = [];
    for (const cat of data.categories) {
      for (const c of cat.commands) {
        if (c.pinned) {
          out.push({ ...c, category: cat.name, categoryId: cat.id, icon: cat.icon });
        }
      }
    }
    return out;
  }, [data]);

  // Nếu đang ở tab Đã ghim mà bỏ ghim hết thì quay về danh mục đầu tiên
  useEffect(() => {
    if (active === PINNED_TAB && data && pinnedCommands.length === 0) {
      setActive(data.categories[0]?.id || null);
    }
  }, [active, data, pinnedCommands.length]);

  // Tìm kiếm không phân biệt dấu tiếng Việt + nhiều từ khoá
  const results = useMemo(
    () => searchCommands(data, debouncedQuery),
    [debouncedQuery, data]
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [debouncedQuery]);

  // Phím tắt toàn trang: / để tìm kiếm, Esc để xoá tìm kiếm
  useEffect(() => {
    function onKey(e) {
      const tag = document.activeElement?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === "Escape" && query) {
        setQuery("");
        inputRef.current?.blur();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [query]);

  async function handleSearchKeyDown(e) {
    if (!results?.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      const chosen = results[selectedIndex];
      if (!chosen) return;
      e.preventDefault();
      try {
        await navigator.clipboard.writeText(chosen.cmd);
        setCopiedUid(chosen.uid);
        flashNotice(`✓ Đã chép: ${chosen.cmd}`);
        setTimeout(() => setCopiedUid(null), 1500);
      } catch {}
    }
  }

  const searching = results !== null;
  const viewingPinned = !searching && active === PINNED_TAB;
  const detail = !searching && !viewingPinned
    ? data?.categories.find((c) => c.id === active) || null
    : null;

  const sortedDetailCommands = useMemo(() => {
    if (!detail) return [];
    return [...detail.commands].sort(
      (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    );
  }, [detail]);

  const total = data ? data.categories.reduce((s, c) => s + c.commands.length, 0) : 0;
  const mode = searching ? "SEARCH" : adding || addingCategory || editingCategory ? "INSERT" : "NORMAL";

  return (
    <div className="shell">
      <header className="titlebar">
        <span className="titlebar-dots" aria-hidden="true"><i /> <i /> <i /></span>
        <span className="titlebar-text">devops-cheatsheet — bash</span>
        <div className="titlebar-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={handleImportFile}
          />
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Nhập dữ liệu từ file JSON"
          >
            ↑ nhập JSON
          </button>
          <button
            type="button"
            className="toolbar-btn"
            onClick={exportJson}
            title="Xuất dữ liệu hiện tại ra file JSON"
          >
            ↓ xuất JSON
          </button>
          {desktop && (
            <button
              type="button"
              className="toolbar-btn"
              onClick={backup}
              title="Lưu bản sao SQLite (.db)"
            >
              ↓ sao lưu .db
            </button>
          )}
          <button
            type="button"
            className="toolbar-btn"
            onClick={resetAll}
            title="Khôi phục dữ liệu gốc"
          >
            ↺ khôi phục gốc
          </button>
        </div>
      </header>

      <div className="hero">
        <h1 className="hero-title">DevOps Cheatsheet</h1>
        <p className="hero-sub">
          Tra cứu không dấu, điền nhanh biến <code>{`<...>
          `.trim()}</code>, ghim lệnh tủ. Nhấn <kbd>/</kbd> để tìm, <kbd>↑</kbd><kbd>↓</kbd> + <kbd>Enter</kbd> để chép.
        </p>
        <label className="search-prompt">
          <span className="search-user">dev@ops</span>
          <span className="search-sep">:~$</span>
          <span className="search-grep">grep</span>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder='"docker ip", "khoi dong", "rollout", "ssl"...'
            aria-label="Tìm kiếm lệnh"
          />
        </label>
      </div>

      {error && <div className="error-box">⚠ {error}</div>}

      {!searching && data && (
        <nav className="tabs" aria-label="Danh mục">
          {pinnedCommands.length > 0 && (
            <button
              type="button"
              className={`tab pinned-tab ${active === PINNED_TAB ? "active" : ""}`}
              onClick={() => {
                setActive(PINNED_TAB);
                setAdding(false);
                setAddingCategory(false);
                setEditingCategory(false);
              }}
            >
              <span className="tab-icon">★</span> Đã ghim
              <span className="tab-count">{pinnedCommands.length}</span>
            </button>
          )}
          {data.categories.map((c) => (
            <button
              type="button"
              key={c.id}
              className={`tab ${active === c.id ? "active" : ""}`}
              onClick={() => {
                setActive(c.id);
                setAdding(false);
                setAddingCategory(false);
                setEditingCategory(false);
              }}
            >
              <span className="tab-icon">{c.icon}</span> {c.name}
              <span className="tab-count">{c.commands.length}</span>
            </button>
          ))}
          <button
            type="button"
            className={`tab add-cat-tab ${addingCategory ? "active" : ""}`}
            onClick={() => {
              setAddingCategory((v) => !v);
              setEditingCategory(false);
              setAdding(false);
            }}
            title="Tạo danh mục mới"
          >
            + Danh mục
          </button>
        </nav>
      )}

      <main className="content">
        {!searching && addingCategory && (
          <div className="panel-box">
            <p className="panel-title">+ Tạo danh mục mới</p>
            <CategoryForm
              onSave={addCategory}
              onCancel={() => setAddingCategory(false)}
            />
          </div>
        )}

        {searching ? (
          <>
            <p className="section-label">
              {results.length
                ? `${results.length} kết quả cho "${debouncedQuery.trim()}" — nhấn ↑/↓ chọn và Enter để sao chép`
                : `Không tìm thấy lệnh nào cho "${debouncedQuery.trim()}". Thử từ khoá khác.`}
            </p>
            {results.map((r, idx) => (
              <CommandRow
                key={r.uid}
                item={r}
                catId={r.categoryId}
                showCategory
                highlightQuery={debouncedQuery}
                isSelected={idx === selectedIndex}
                externalCopied={copiedUid === r.uid}
                onEdit={editCommand}
                onDelete={deleteCommand}
                onTogglePin={togglePin}
                onCopySuccess={(cmd) => flashNotice(`✓ Đã chép: ${cmd}`)}
              />
            ))}
          </>
        ) : viewingPinned ? (
          <>
            <div className="section-head">
              <p className="section-label">
                ★ Lệnh đã ghim — tập hợp các lệnh bạn dùng thường xuyên nhất
              </p>
            </div>
            {pinnedCommands.map((r) => (
              <CommandRow
                key={r.uid}
                item={r}
                catId={r.categoryId}
                showCategory
                onEdit={editCommand}
                onDelete={deleteCommand}
                onTogglePin={togglePin}
                onCopySuccess={(cmd) => flashNotice(`✓ Đã chép: ${cmd}`)}
              />
            ))}
          </>
        ) : detail ? (
          <>
            <div className="section-head">
              <p className="section-label">
                {detail.icon} {detail.name} — {detail.description}
              </p>
              <div className="section-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    setEditingCategory((v) => !v);
                    setAdding(false);
                  }}
                >
                  Sửa mục
                </button>
                {data.categories.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn danger"
                    onClick={() => deleteCategory(detail)}
                  >
                    Xoá mục
                  </button>
                )}
                <button
                  type="button"
                  className="btn primary add-btn"
                  onClick={() => {
                    setAdding(true);
                    setEditingCategory(false);
                  }}
                >
                  + Thêm lệnh
                </button>
              </div>
            </div>

            {editingCategory && (
              <div className="panel-box">
                <p className="panel-title">Chỉnh sửa danh mục</p>
                <CategoryForm
                  initial={detail}
                  onSave={(vals) => updateCategory(detail.id, vals)}
                  onCancel={() => setEditingCategory(false)}
                />
              </div>
            )}

            {adding && (
              <div className="cmd-row">
                <CommandForm
                  onSave={(vals) => {
                    addCommand(detail.id, vals);
                    setAdding(false);
                  }}
                  onCancel={() => setAdding(false)}
                />
              </div>
            )}

            {sortedDetailCommands.map((c) => (
              <CommandRow
                key={c.uid}
                item={c}
                catId={detail.id}
                onEdit={editCommand}
                onDelete={deleteCommand}
                onTogglePin={togglePin}
                onCopySuccess={(cmd) => flashNotice(`✓ Đã chép: ${cmd}`)}
              />
            ))}

            {detail.commands.length === 0 && !adding && (
              <p className="cmd-desc" style={{ marginLeft: 0 }}>
                Chưa có lệnh nào. Bấm &quot;+ Thêm lệnh&quot; để bắt đầu.
              </p>
            )}
          </>
        ) : (
          !error && <p className="section-label">Đang tải…</p>
        )}
      </main>

      <footer className="statusbar">
        <span className={`status-chunk mode mode-${mode.toLowerCase()}`}>{mode}</span>
        <span className="status-chunk">{total} lệnh</span>
        {pinnedCommands.length > 0 && (
          <span className="status-chunk status-pinned">★ {pinnedCommands.length}</span>
        )}
        <span className={`status-chunk grow ${notice ? "status-notice" : ""}`}>
          {notice || "dữ liệu lưu trên máy bạn"}
        </span>
        <span className="status-chunk">utf-8</span>
      </footer>
    </div>
  );
}
