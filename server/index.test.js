import test from "node:test";
import assert from "node:assert/strict";
import { app } from "./index.js";

async function withServer(fn) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("API health, categories, and accent-insensitive multi-token search", async () => {
  await withServer(async (baseUrl) => {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.status, "ok");

    const categories = await fetch(`${baseUrl}/api/categories`).then((r) => r.json());
    assert.ok(Array.isArray(categories) && categories.length >= 9);
    assert.ok(categories.every((c) => c.id && c.name && c.count > 0));
    assert.ok(categories.some((c) => c.id === "helm"));

    const seed = await fetch(`${baseUrl}/api/seed`).then((r) => r.json());
    assert.equal(seed.categories.length, categories.length);

    const docker = await fetch(`${baseUrl}/api/categories/docker`).then((r) => r.json());
    assert.equal(docker.id, "docker");
    assert.ok(docker.commands.length > 0);

    const missing = await fetch(`${baseUrl}/api/categories/khong-ton-tai`);
    assert.equal(missing.status, 404);

    // Tìm kiếm không dấu tiếng Việt ("khoi dong" khớp "khởi động")
    const noAccent = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent("khoi dong")}`).then((r) => r.json());
    assert.ok(noAccent.length > 0, "Phải tìm thấy lệnh có mô tả 'khởi động' khi gõ không dấu");

    // Tìm kiếm nhiều từ khoá rời nhau ("docker ip")
    const multiToken = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent("docker ip")}`).then((r) => r.json());
    assert.ok(
      multiToken.some((item) => item.cmd.includes("docker inspect")),
      "Phải tìm thấy lệnh docker inspect lấy IP"
    );
  });
});
