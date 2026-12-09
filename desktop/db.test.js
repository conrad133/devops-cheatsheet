const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const initSqlJs = require("sql.js");
const { openDatabase } = require("./db");

test("SQLite desktop store lưu lệnh ghim, danh mục mới và tự nâng cấp DB phiên bản cũ", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cheatsheet-db-"));
  try {
    // Giả lập file SQLite phiên bản cũ (chưa có cột pinned)
    const dataFolder = path.join(tmpDir, "data");
    fs.mkdirSync(dataFolder, { recursive: true });
    const wasmBinary = fs.readFileSync(require.resolve("sql.js/dist/sql-wasm.wasm"));
    const SQL = await initSqlJs({ wasmBinary });
    const legacyDb = new SQL.Database();
    legacyDb.run("CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL, description TEXT NOT NULL, position INTEGER NOT NULL)");
    legacyDb.run("CREATE TABLE commands (uid TEXT PRIMARY KEY, category_id TEXT NOT NULL, cmd TEXT NOT NULL, description TEXT NOT NULL, position INTEGER NOT NULL)");
    legacyDb.run("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    legacyDb.run("INSERT INTO categories VALUES ('docker', 'Docker', '🐳', 'Container', 0)");
    legacyDb.run("INSERT INTO commands VALUES ('u1', 'docker', 'docker ps', 'Xem container', 0)");
    fs.writeFileSync(path.join(dataFolder, "cheatsheets.db"), Buffer.from(legacyDb.export()));
    legacyDb.close();

    const store = await openDatabase(tmpDir);
    const initial = store.read();
    assert.equal(initial.categories.length, 1);
    assert.equal(initial.categories[0].commands[0].cmd, "docker ps");
    assert.equal(initial.categories[0].commands[0].pinned, undefined);

    // Ghi lệnh có gắn pinned và thêm danh mục mới
    store.replace({
      categories: [
        {
          id: "docker",
          name: "Docker",
          icon: "🐳",
          description: "Container",
          commands: [{ uid: "u1", cmd: "docker ps", desc: "Xem container", pinned: true }],
        },
        {
          id: "helm",
          name: "Helm",
          icon: "⎈",
          description: "K8s package manager",
          commands: [{ uid: "u2", cmd: "helm ls -A", desc: "Liệt kê release" }],
        },
      ],
    });

    // Mở lại từ ổ cứng để chắc chắn dữ liệu đã được lưu bền vững
    const reopened = await openDatabase(tmpDir);
    const saved = reopened.read();
    assert.equal(saved.categories.length, 2);
    assert.equal(saved.categories[0].commands[0].pinned, true);
    assert.equal(saved.categories[1].id, "helm");

    // Dữ liệu sai phải bị chặn và không làm hỏng dữ liệu cũ
    assert.throws(() => reopened.replace({ categories: [] }));
    assert.equal(reopened.read().categories.length, 2);

    // Sao lưu ra bytes và khôi phục trực tiếp qua restore(bytes)
    const backupBytes = reopened.backup();
    reopened.reset();
    assert.ok(reopened.read().categories.length >= 9);
    assert.ok(reopened.seed().categories.some((c) => c.id === "helm"));

    const restored = reopened.restore(backupBytes);
    assert.equal(restored.categories.length, 2);
    assert.equal(restored.categories[0].commands[0].pinned, true);

    // File rác không phải SQLite phải bị từ chối an toàn
    assert.throws(() => reopened.restore(Buffer.from("not-a-sqlite-file")), /SQLite/);
    assert.equal(reopened.read().categories.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
