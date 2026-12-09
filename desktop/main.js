// Electron main process
// Chạy một HTTP server nội bộ (chỉ lắng nghe 127.0.0.1) phục vụ frontend build
// và API /api/* từ SQLite trên máy người dùng — app hoạt động offline 100%.

const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  globalShortcut,
  nativeImage,
  shell,
} = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { openDatabase } = require("./db");

const ROOT = __dirname; // trong bản đóng gói, __dirname trỏ vào app.asar
const PUBLIC_DIR = path.join(ROOT, "public");
const QUICK_SHORTCUT = "CommandOrControl+Shift+Space";
// Icon terminal >_ bảng màu Gruvbox 32x32 PNG nhúng sẵn cho cửa sổ & System Tray
const TRAY_ICON_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAk0lEQVR42mNgQAMBnq7/aYkZ8AGQAlkFRZpinI6gh+U4HUFPyzEcMRCWozhi1AGjDsDlgL4DNXA84A6glSNIcgAtHEEwDdDaEUQlQlo6guhcQCtHkJQNaeEIksuBAXXAgIbAgKaBAc0FA1oOkGL5r736BDFN6wKaO4BQUNLEAaMNkpHjgAHvmAyKrtmg6JwOVPccALYu/cwleHCYAAAAAElFTkSuQmCC";

let store;
let serverPort;
let mainWindow = null;
let tray = null;
let isQuitting = false;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function rawBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Dữ liệu quá lớn"));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function body(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new Error("Content-Type phải là application/json");
  }
  const buf = await rawBody(req, 2 * 1024 * 1024);
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    throw new Error("JSON không hợp lệ");
  }
}

async function handleApi(req, res, url) {
  // Chỉ cho phép trang của ứng dụng ghi dữ liệu qua HTTP loopback.
  if (req.method !== "GET" && req.headers.origin !== `http://127.0.0.1:${serverPort}`) {
    return json(res, 403, { error: "Nguồn yêu cầu không hợp lệ" });
  }
  try {
    if (url.pathname === "/api/health" && req.method === "GET") {
      return json(res, 200, { status: "ok", desktop: true, shortcut: "Ctrl+Shift+Space" });
    }
    if (url.pathname === "/api/seed" && req.method === "GET") {
      return json(res, 200, store.seed());
    }
    if (url.pathname === "/api/migrate" && req.method === "POST") {
      const payload = await body(req);
      return json(res, 200, store.migrate(payload.local || null));
    }
    if (url.pathname === "/api/all" && req.method === "PUT") {
      store.replace(await body(req));
      return json(res, 200, store.read());
    }
    if (url.pathname === "/api/reset" && req.method === "POST") {
      await body(req);
      return json(res, 200, store.reset());
    }
    if (url.pathname === "/api/restore-db" && req.method === "POST") {
      const bytes = await rawBody(req, 10 * 1024 * 1024);
      return json(res, 200, store.restore(bytes));
    }
    if (url.pathname === "/api/backup" && req.method === "GET") {
      const bytes = store.backup();
      res.writeHead(200, {
        "Content-Type": "application/vnd.sqlite3",
        "Content-Disposition": 'attachment; filename="devops-cheatsheet-backup.db"',
        "Content-Length": bytes.length,
      });
      return res.end(bytes);
    }

    const data = store.read();
    if (url.pathname === "/api/all" && req.method === "GET") return json(res, 200, data);

    if (url.pathname === "/api/categories" && req.method === "GET") {
      return json(
        res,
        200,
        data.categories.map(({ id, name, icon, description, commands }) => ({
          id,
          name,
          icon,
          description,
          count: commands.length,
        }))
      );
    }

    const catMatch = url.pathname.match(/^\/api\/categories\/([\w-]+)$/);
    if (catMatch && req.method === "GET") {
      const cat = data.categories.find((c) => c.id === catMatch[1]);
      return cat ? json(res, 200, cat) : json(res, 404, { error: "Không tìm thấy category" });
    }

    if (url.pathname === "/api/search" && req.method === "GET") {
      const norm = (s = "") =>
        s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
      const tokens = norm(url.searchParams.get("q") || "").trim().split(/\s+/).filter(Boolean);
      if (!tokens.length) return json(res, 200, []);
      const results = [];
      for (const cat of data.categories) {
        const normCat = norm(cat.name);
        for (const c of cat.commands) {
          const haystack = `${norm(c.cmd)} ${norm(c.desc)} ${normCat}`;
          if (tokens.every((t) => haystack.includes(t))) {
            results.push({ ...c, category: cat.name, categoryId: cat.id, icon: cat.icon });
          }
        }
      }
      return json(res, 200, results.slice(0, 50));
    }

    json(res, 404, { error: "Not found" });
  } catch (error) {
    console.error("Desktop API:", error);
    if (!res.headersSent && !res.destroyed) json(res, 400, { error: error.message });
  }
}

function serveStatic(res, urlPath) {
  let filePath = path.resolve(PUBLIC_DIR, `.${urlPath}`);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) filePath = path.join(PUBLIC_DIR, "index.html");
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, "index.html"); // SPA fallback
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      if (url.pathname.startsWith("/api/")) return handleApi(req, res, url);
      if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
      serveStatic(res, url.pathname === "/" ? "/index.html" : url.pathname);
    });
    // Cổng 0 = hệ điều hành tự chọn cổng trống, tránh xung đột
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function showAndFocusSearch() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents
    .executeJavaScript('window.dispatchEvent(new CustomEvent("cheatsheet:focus-search"))')
    .catch(() => {});
}

function toggleQuickWindow() {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    showAndFocusSearch();
  }
}

function setupTray(icon) {
  try {
    tray = new Tray(icon.resize({ width: 16, height: 16 }));
    tray.setToolTip("DevOps Cheatsheet (Ctrl+Shift+Space)");
    const rebuildMenu = () => {
      const pinnedTop = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isAlwaysOnTop());
      const menu = Menu.buildFromTemplate([
        { label: "Mở / Ẩn nhanh (Ctrl+Shift+Space)", click: toggleQuickWindow },
        {
          label: "Luôn nổi trên cùng",
          type: "checkbox",
          checked: pinnedTop,
          click: (item) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.setAlwaysOnTop(item.checked);
            }
          },
        },
        { type: "separator" },
        {
          label: "Thoát DevOps Cheatsheet",
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ]);
      tray.setContextMenu(menu);
    };
    rebuildMenu();
    tray.on("click", toggleQuickWindow);
    tray.on("right-click", rebuildMenu);
  } catch {
    tray = null;
  }
}

async function createWindow() {
  if (!serverPort) serverPort = await startServer();
  const appIcon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
  mainWindow = new BrowserWindow({
    width: 1020,
    height: 780,
    minWidth: 420,
    icon: appIcon,
    backgroundColor: "#1d2021",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  // Link ngoài (nếu có) mở bằng trình duyệt mặc định thay vì trong app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  // Nếu có khay hệ thống (System Tray), bấm dấu X sẽ thu gọn xuống khay để gọi nhanh bằng Ctrl+Shift+Space
  mainWindow.on("close", (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.loadURL(`http://127.0.0.1:${serverPort}`);
}

// Đảm bảo chỉ chạy 1 tiến trình duy nhất để bảo vệ file SQLite
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => showAndFocusSearch());

  app.whenReady()
    .then(async () => {
      store = await openDatabase(app.getPath("userData"));
      await createWindow();
      setupTray(nativeImage.createFromDataURL(TRAY_ICON_DATA_URL));
      try {
        globalShortcut.register(QUICK_SHORTCUT, toggleQuickWindow);
      } catch {}
    })
    .catch(console.error);

  app.on("before-quit", () => {
    isQuitting = true;
  });
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && !tray) app.quit();
  });
  app.on("activate", () => {
    showAndFocusSearch();
  });
}
