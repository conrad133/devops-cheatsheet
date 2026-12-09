import test from "node:test";
import assert from "node:assert/strict";
import {
  extractPlaceholders,
  highlightSegments,
  mergeCheatsheetData,
  normalizeText,
  resolveCommand,
  searchCommands,
  slugifyCategoryId,
  validateImportData,
} from "./cheatsheet.js";

test("normalizeText và slugifyCategoryId xử lý tiếng Việt có dấu và trùng ID", () => {
  assert.equal(normalizeText("Đặt quyền & Khởi động"), "dat quyen & khoi dong");
  assert.equal(slugifyCategoryId("Hệ thống & Mạng", []), "he-thong-mang");
  assert.equal(slugifyCategoryId("Docker", ["docker", "docker-2"]), "docker-3");
});

test("extractPlaceholders và resolveCommand tách biến chính xác, bỏ qua redirect bash", () => {
  assert.deepEqual(
    extractPlaceholders("kubectl logs -f <pod-name> -c <container> -n <pod-name>"),
    ["pod-name", "container"]
  );
  // Không nhận nhầm toán tử redirect 2>/dev/null
  assert.deepEqual(extractPlaceholders("find / -type f -size +500M 2>/dev/null"), []);

  assert.equal(
    resolveCommand("kubectl logs -f <pod-name> -c <container>", {
      "pod-name": "api-7d8f",
      container: "",
    }),
    "kubectl logs -f api-7d8f -c <container>"
  );
});

test("searchCommands hỗ trợ không dấu, nhiều từ khoá và ưu tiên lệnh ghim", () => {
  const sample = {
    categories: [
      {
        id: "docker",
        name: "Docker",
        icon: "🐳",
        description: "Container",
        commands: [
          { uid: "1", cmd: "docker ps", desc: "Liệt kê container đang chạy" },
          { uid: "2", cmd: "docker compose up -d", desc: "Khởi động toàn bộ stack", pinned: true },
        ],
      },
    ],
  };

  const res = searchCommands(sample, "khoi dong stack");
  assert.equal(res.length, 1);
  assert.equal(res[0].uid, "2");
});

test("highlightSegments đánh dấu chính xác từng từ khoá không dấu trên chuỗi có dấu và emoji", () => {
  const segs = highlightSegments("🐳 Khởi động nhanh", "khoi dong");
  assert.deepEqual(segs, [
    { text: "🐳 ", match: false },
    { text: "Khởi", match: true },
    { text: " ", match: false },
    { text: "động", match: true },
    { text: " nhanh", match: false },
  ]);
});

test("validateImportData chuẩn hoá dữ liệu hợp lệ và chặn dữ liệu sai", () => {
  const valid = validateImportData({
    categories: [
      {
        id: "helm",
        name: " Helm ",
        icon: "⎈",
        description: "Quản lý gói K8s",
        commands: [{ cmd: " helm list -A ", desc: "Liệt kê release", pinned: true }],
      },
    ],
  });
  assert.equal(valid.categories[0].name, "Helm");
  assert.ok(valid.categories[0].commands[0].uid);
  assert.equal(valid.categories[0].commands[0].pinned, true);

  assert.throws(() => validateImportData({ categories: [] }), /categories/);
  assert.throws(
    () =>
      validateImportData({
        categories: [{ id: "bad id!", name: "X", icon: "📦", description: "", commands: [] }],
      }),
    /không hợp lệ/
  );
});

test("mergeCheatsheetData chỉ bổ sung lệnh và danh mục mới, giữ nguyên chỉnh sửa cá nhân", () => {
  const current = {
    categories: [
      {
        id: "docker",
        name: "Docker",
        icon: "🐳",
        description: "Container",
        commands: [
          { uid: "u1", cmd: "docker ps", desc: "Mô tả riêng của tôi", pinned: true },
        ],
      },
    ],
  };
  const incoming = {
    categories: [
      {
        id: "docker",
        name: "Docker",
        icon: "🐳",
        description: "Container",
        commands: [
          { uid: "u1", cmd: "docker ps", desc: "Mô tả gốc" },
          { cmd: "docker stats", desc: "Xem CPU/RAM" },
        ],
      },
      {
        id: "helm",
        name: "Helm",
        icon: "⎈",
        description: "K8s package manager",
        commands: [{ cmd: "helm list -A", desc: "Liệt kê release" }],
      },
    ],
  };

  const merged = mergeCheatsheetData(current, incoming);
  assert.equal(merged.addedCategories, 1);
  assert.equal(merged.addedCommands, 2);
  assert.equal(merged.data.categories.length, 2);
  // Lệnh cũ giữ nguyên mô tả cá nhân và trạng thái ghim
  assert.equal(merged.data.categories[0].commands[0].desc, "Mô tả riêng của tôi");
  assert.equal(merged.data.categories[0].commands[0].pinned, true);
  assert.equal(merged.data.categories[0].commands[1].cmd, "docker stats");
  assert.equal(merged.data.categories[1].id, "helm");
});
