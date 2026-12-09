import { useEffect, useMemo, useRef, useState } from "react";
import {
  ImportJsonModal,
  ResetSyncModal,
  ShortcutsModal,
} from "./components/ActionModals";
import { CategoryForm, CommandForm } from "./components/CommandForms";
import { CommandRow } from "./components/CommandRow";
import {
  makeId,
  mergeCheatsheetData,
  resolveCommand,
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
  const [sharedVars, setSharedVars] = useState({});
  const [pendingImport, setPendingImport] = useState(null);
  const [showResetModal, setShowResetModal] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);
  const [desktop, setDesktop] = useState(false);

  const desktopRef = useRef(false);
  const saveQueue = useRef(Promise.resolve());
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const dbFileInputRef = useRef(null);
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

  // Nhận sự kiện từ phím tắt toàn cục Ctrl+Shift+Space trên bản Desktop Electron
  useEffect(() => {
    function onFocusSearch() {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
    window.addEventListener("cheatsheet:focus-search", onFocusSearch);
    return () => window.removeEventListener("cheatsheet:focus-search", onFocusSearch);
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

  function handleChangeVar(name, val) {
    setSharedVars((prev) => {
      const next = { ...prev };
      if (val) next[name] = val;
      else delete next[name];
      return next;
    });
  }

  function handleClearVars(names) {
    if (!names) {
      setSharedVars({});
      return;
    }
    setSharedVars((prev) => {
      const next = { ...prev };
      for (const n of names) delete next[n];
      return next;
    });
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
    if (!file || !data) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validated = validateImportData(parsed);
      const totalCommands = validated.categories.reduce((s, c) => s + c.commands.length, 0);
      const mergedPreview = mergeCheatsheetData(data, validated);
      setPendingImport({
        fileName: file.name,
        validated,
        merged: mergedPreview.data,
        totalCategories: validated.categories.length,
        totalCommands,
        addedCategories: mergedPreview.addedCategories,
        addedCommands: mergedPreview.addedCommands,
      });
    } catch (err) {
      setError(`Không nhập được file JSON: ${err.message}`);
    }
  }

  function confirmImportMerge() {
    if (!pendingImport) return;
    save(pendingImport.merged);
    flashNotice(
      `Đã gộp thêm ${pendingImport.addedCategories} danh mục, ${pendingImport.addedCommands} lệnh mới`
    );
    setPendingImport(null);
  }

  function confirmImportReplace() {
    if (!pendingImport) return;
    save(pendingImport.validated);
    setActive(pendingImport.validated.categories[0]?.id || null);
    setQuery("");
    flashNotice(
      `Đã thay thế bằng ${pendingImport.totalCategories} danh mục (${pendingImport.totalCommands} lệnh)`
    );
    setPendingImport(null);
  }

  async function syncMissingSeedCommands() {
    setShowResetModal(false);
    try {
      const seedRaw = await api("/api/seed");
      const merged = mergeCheatsheetData(data, seedRaw);
      save(merged.data);
      if (merged.addedCategories > 0 || merged.addedCommands > 0) {
        flashNotice(
          `Đã bổ sung ${merged.addedCategories} danh mục mới, ${merged.addedCommands} lệnh mẫu`
        );
      } else {
        flashNotice("Dữ liệu của bạn đã có đầy đủ mọi lệnh mẫu mới nhất");
      }
    } catch (e) {
      setError(`Không đồng bộ được lệnh mẫu: ${e.message}`);
    }
  }

  async function hardResetAll() {
    setShowResetModal(false);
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
        flashNotice("Đã khôi phục hoàn toàn về mặc định");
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
        flashNotice("Đã khôi phục hoàn toàn về mặc định");
      })
      .catch(() => setError("Không tải được dữ liệu gốc từ server."));
  }

  async function backupDb() {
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

  async function handleRestoreDbFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (
      !window.confirm(
        `Khôi phục cơ sở dữ liệu SQLite từ "${file.name}"?\nDữ liệu hiện tại trên máy sẽ được thay bằng bản sao lưu này.`
      )
    ) {
      return;
    }
    await saveQueue.current;
    try {
      const bytes = await file.arrayBuffer();
      const restored = await api("/api/restore-db", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: bytes,
      });
      setData(restored);
      setActive(restored.categories[0]?.id || null);
      setError(null);
      flashNotice(`Đã khôi phục SQLite từ "${file.name}"`);
    } catch (err) {
      setError(`Không khôi phục được file .db: ${err.message}`);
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

  const modalOpen = Boolean(pendingImport || showResetModal || showShortcuts);

  // Phím tắt toàn trang: / tìm kiếm, ? bảng phím tắt, 1-9 chuyển tab, Esc xoá tìm kiếm
  useEffect(() => {
    function onKey(e) {
      if (modalOpen) return;
      const tag = document.activeElement?.tagName;
      const inField = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "/" && !inField) {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === "?" && !inField) {
        e.preventDefault();
        setShowShortcuts(true);
      } else if (!inField && !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-9]$/.test(e.key) && data) {
        const tabs = [
          ...(pinnedCommands.length > 0 ? [PINNED_TAB] : []),
          ...data.categories.map((c) => c.id),
        ];
        const target = tabs[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          setActive(target);
          setAdding(false);
          setAddingCategory(false);
          setEditingCategory(false);
        }
      } else if (e.key === "Escape" && query) {
        setQuery("");
        inputRef.current?.blur();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [query, modalOpen, data, pinnedCommands.length]);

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
      const resolved = resolveCommand(chosen.cmd, sharedVars);
      try {
        await navigator.clipboard.writeText(resolved);
        setCopiedUid(chosen.uid);
        flashNotice(`✓ Đã chép: ${resolved.split("\n")[0]}`);
        setTimeout(() => setCopiedUid(null), 1500);
      } catch {}
    }
  }

  const searching = results !== null;
  const viewingPinned = !searching && active === PINNED_TAB;
  const detail =
    !searching && !viewingPinned
      ? data?.categories.find((c) => c.id === active) || null
      : null;

  const sortedDetailCommands = useMemo(() => {
    if (!detail) return [];
    return [...detail.commands].sort(
      (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    );
  }, [detail]);

  const activeVarEntries = Object.entries(sharedVars).filter(([, v]) => v.trim());
  const total = data ? data.categories.reduce((s, c) => s + c.commands.length, 0) : 0;
  const mode = searching
    ? "SEARCH"
    : adding || addingCategory || editingCategory
    ? "INSERT"
    : "NORMAL";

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
            title="Nhập hoặc gộp dữ liệu từ file JSON"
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
            <>
              <input
                ref={dbFileInputRef}
                type="file"
                accept=".db,.sqlite,.sqlite3,application/vnd.sqlite3,application/octet-stream"
                hidden
                onChange={handleRestoreDbFile}
              />
              <button
                type="button"
                className="toolbar-btn"
                onClick={() => dbFileInputRef.current?.click()}
                title="Khôi phục trực tiếp từ file sao lưu SQLite (.db)"
              >
                ↑ khôi phục .db
              </button>
              <button
                type="button"
                className="toolbar-btn"
                onClick={backupDb}
                title="Lưu bản sao SQLite (.db)"
              >
                ↓ sao lưu .db
              </button>
            </>
          )}
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => setShowResetModal(true)}
            title="Đồng bộ lệnh mẫu mới hoặc khôi phục về mặc định"
          >
            ↺ đồng bộ / gốc
          </button>
        </div>
      </header>

      <div className="hero">
        <h1 className="hero-title">DevOps Cheatsheet</h1>
        <p className="hero-sub">
          Tra cứu không dấu, điền biến <code>{`<...>`}</code> dùng chung giữa các lệnh, ghim lệnh
          tủ. Nhấn <kbd>/</kbd> tìm, <kbd>1</kbd>–<kbd>9</kbd> chuyển tab, <kbd>?</kbd> xem phím tắt.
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
            placeholder='"docker ip", "khoi dong", "helm", "rollout"...'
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

      {activeVarEntries.length > 0 && (
        <div className="active-vars-bar" aria-label="Biến đang điền sẵn">
          <span className="active-vars-label">Biến đang dùng:</span>
          {activeVarEntries.map(([name, val]) => (
            <span key={name} className="active-var-chip">
              <code>{`<${name}>`}</code>=<strong>{val}</strong>
              <button
                type="button"
                onClick={() => handleChangeVar(name, "")}
                aria-label={`Xoá biến ${name}`}
                title={`Xoá giá trị biến <${name}>`}
              >
                ×
              </button>
            </span>
          ))}
          <button
            type="button"
            className="active-vars-clear"
            onClick={() => handleClearVars()}
          >
            Xoá tất cả
          </button>
        </div>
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
                sharedVars={sharedVars}
                onChangeVar={handleChangeVar}
                onClearVars={handleClearVars}
                onEdit={editCommand}
                onDelete={deleteCommand}
                onTogglePin={togglePin}
                onCopySuccess={(cmd) => flashNotice(`✓ Đã chép: ${cmd.split("\n")[0]}`)}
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
                sharedVars={sharedVars}
                onChangeVar={handleChangeVar}
                onClearVars={handleClearVars}
                onEdit={editCommand}
                onDelete={deleteCommand}
                onTogglePin={togglePin}
                onCopySuccess={(cmd) => flashNotice(`✓ Đã chép: ${cmd.split("\n")[0]}`)}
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
                sharedVars={sharedVars}
                onChangeVar={handleChangeVar}
                onClearVars={handleClearVars}
                onEdit={editCommand}
                onDelete={deleteCommand}
                onTogglePin={togglePin}
                onCopySuccess={(cmd) => flashNotice(`✓ Đã chép: ${cmd.split("\n")[0]}`)}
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
          {notice || (desktop ? "SQLite offline · Ctrl+Shift+Space" : "dữ liệu lưu trên máy bạn")}
        </span>
        <button
          type="button"
          className="status-chunk status-btn"
          onClick={() => setShowShortcuts(true)}
          title="Xem danh sách phím tắt (?)"
        >
          ? phím tắt
        </button>
        <span className="status-chunk">utf-8</span>
      </footer>

      {pendingImport && (
        <ImportJsonModal
          pendingImport={pendingImport}
          onMerge={confirmImportMerge}
          onReplace={confirmImportReplace}
          onClose={() => setPendingImport(null)}
        />
      )}

      {showResetModal && (
        <ResetSyncModal
          onSyncSeed={syncMissingSeedCommands}
          onHardReset={hardResetAll}
          onClose={() => setShowResetModal(false)}
        />
      )}

      {showShortcuts && (
        <ShortcutsModal desktop={desktop} onClose={() => setShowShortcuts(false)} />
      )}
    </div>
  );
}
