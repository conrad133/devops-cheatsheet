import { useEffect } from "react";

export function ModalShell({ title, onClose, children }) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div className="modal-card">
        <div className="modal-head">
          <span className="modal-title">{title}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Đóng">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function ShortcutsModal({ desktop, onClose }) {
  const rows = [
    { keys: ["/"], desc: "Nhảy nhanh vào ô tìm kiếm lệnh" },
    { keys: ["↑", "↓"], desc: "Di chuyển qua các kết quả đang tìm kiếm" },
    { keys: ["Enter"], desc: "Sao chép ngay lệnh đang chọn (tự điền biến nếu có)" },
    { keys: ["1", "…", "9"], desc: "Chuyển nhanh giữa các tab danh mục" },
    { keys: ["Shift", "Enter"], desc: "Xuống dòng khi nhập lệnh hoặc script nhiều dòng" },
    { keys: ["Esc"], desc: "Đóng hộp thoại hoặc xoá từ khoá tìm kiếm" },
    { keys: ["?"], desc: "Mở / đóng bảng tra cứu phím tắt này" },
  ];
  if (desktop) {
    rows.unshift({
      keys: ["Ctrl", "Shift", "Space"],
      desc: "Bật / ẩn nhanh cửa sổ từ bất kỳ ứng dụng nào (System Tray)",
    });
  }

  return (
    <ModalShell title="⌨️ Phím tắt nhanh" onClose={onClose}>
      <div className="shortcut-list">
        {rows.map((r, i) => (
          <div key={i} className="shortcut-row">
            <span className="shortcut-keys">
              {r.keys.map((k, j) => (
                <kbd key={j}>{k}</kbd>
              ))}
            </span>
            <span className="shortcut-desc">{r.desc}</span>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}

export function ImportJsonModal({ pendingImport, onMerge, onReplace, onClose }) {
  const { fileName, totalCategories, totalCommands, addedCategories, addedCommands } =
    pendingImport;

  return (
    <ModalShell title={`↑ Nhập dữ liệu từ "${fileName}"`} onClose={onClose}>
      <p className="modal-text">
        File chứa <strong>{totalCategories} danh mục</strong> ({totalCommands} lệnh). Bạn muốn xử
        lý dữ liệu này như thế nào?
      </p>
      <div className="modal-options">
        <button type="button" className="modal-option-btn primary" onClick={onMerge}>
          <strong>⊕ Gộp thêm vào dữ liệu hiện tại (Khuyên dùng)</strong>
          <span>
            Giữ nguyên mọi lệnh bạn đang có, bổ sung{" "}
            {addedCategories > 0 || addedCommands > 0
              ? `thêm ${addedCategories} danh mục mới và ${addedCommands} lệnh chưa có.`
              : "các mục còn thiếu (dữ liệu hiện tại đã có đủ các lệnh trong file này)."}
          </span>
        </button>
        <button type="button" className="modal-option-btn danger" onClick={onReplace}>
          <strong>↺ Thay thế toàn bộ</strong>
          <span>Xoá toàn bộ danh sách hiện tại và thay bằng đúng nội dung của file JSON.</span>
        </button>
      </div>
    </ModalShell>
  );
}

export function ResetSyncModal({ onSyncSeed, onHardReset, onClose }) {
  return (
    <ModalShell title="↺ Đồng bộ mẫu & Khôi phục dữ liệu" onClose={onClose}>
      <p className="modal-text">
        Chọn cập nhật bổ sung lệnh mẫu mới hoặc đặt lại toàn bộ về trạng thái ban đầu:
      </p>
      <div className="modal-options">
        <button type="button" className="modal-option-btn primary" onClick={onSyncSeed}>
          <strong>⟳ Bổ sung lệnh mẫu còn thiếu (An toàn)</strong>
          <span>
            Giữ nguyên mọi lệnh và danh mục bạn đã thêm/sửa/ghim, chỉ chèn thêm các danh mục hoặc
            lệnh mẫu mới từ hệ thống (vd: Helm...).
          </span>
        </button>
        <button type="button" className="modal-option-btn danger" onClick={onHardReset}>
          <strong>⚠ Khôi phục hoàn toàn về mặc định</strong>
          <span>Mọi lệnh và danh mục bạn đã tự thêm, sửa hoặc xoá sẽ bị đặt lại về gốc.</span>
        </button>
      </div>
    </ModalShell>
  );
}
