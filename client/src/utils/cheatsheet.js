export const PLACEHOLDER_RE = /<([a-zA-Z][\w-]*)>/g;

export function makeId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function normalizeText(str = "") {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

export function slugifyCategoryId(name, existingIds = []) {
  const taken = new Set(existingIds);
  const base =
    normalizeText(name)
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "category";
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

// Gán uid cho mỗi lệnh để sửa/xoá/ghim chính xác
export function withIds(raw) {
  return {
    categories: raw.categories.map((cat) => ({
      ...cat,
      commands: cat.commands.map((c) => ({
        uid: c.uid || makeId(),
        cmd: c.cmd,
        desc: c.desc,
        ...(c.pinned ? { pinned: true } : {}),
      })),
    })),
  };
}

// Kiểm tra và chuẩn hoá dữ liệu JSON khi người dùng nhập từ file
export function validateImportData(raw) {
  if (!raw || !Array.isArray(raw.categories) || !raw.categories.length || raw.categories.length > 100) {
    throw new Error("File JSON phải chứa mảng categories (1–100 danh mục)");
  }
  const ids = new Set();
  const uids = new Set();
  const categories = raw.categories.map((cat) => {
    if (
      !cat ||
      typeof cat.id !== "string" ||
      !/^[\w-]{1,80}$/.test(cat.id) ||
      ids.has(cat.id) ||
      typeof cat.name !== "string" ||
      !cat.name.trim() ||
      cat.name.length > 200 ||
      typeof cat.icon !== "string" ||
      cat.icon.length > 50 ||
      typeof cat.description !== "string" ||
      cat.description.length > 2000 ||
      !Array.isArray(cat.commands) ||
      cat.commands.length > 10000
    ) {
      throw new Error(`Danh mục "${cat?.name || cat?.id || "?"}" không hợp lệ`);
    }
    ids.add(cat.id);

    const commands = cat.commands.map((c) => {
      if (
        !c ||
        typeof c.cmd !== "string" ||
        !c.cmd.trim() ||
        c.cmd.length > 10000 ||
        typeof c.desc !== "string" ||
        c.desc.length > 10000
      ) {
        throw new Error(`Lệnh trong danh mục "${cat.name}" không hợp lệ`);
      }
      let uid = typeof c.uid === "string" && c.uid.trim() && c.uid.length <= 100 ? c.uid.trim() : makeId();
      if (uids.has(uid)) uid = makeId();
      uids.add(uid);
      return {
        uid,
        cmd: c.cmd.trim(),
        desc: c.desc.trim() || "(chưa có mô tả)",
        ...(c.pinned ? { pinned: true } : {}),
      };
    });

    return {
      id: cat.id,
      name: cat.name.trim(),
      icon: cat.icon.trim() || "📁",
      description: cat.description.trim(),
      commands,
    };
  });

  return { categories };
}

// Tách danh sách tên biến <placeholder> duy nhất theo thứ tự xuất hiện
export function extractPlaceholders(cmd = "") {
  const seen = new Set();
  const list = [];
  for (const match of cmd.matchAll(PLACEHOLDER_RE)) {
    const name = match[1];
    if (!seen.has(name)) {
      seen.add(name);
      list.push(name);
    }
  }
  return list;
}

// Thay giá trị biến đã nhập vào câu lệnh
export function resolveCommand(cmd = "", values = {}) {
  return cmd.replace(PLACEHOLDER_RE, (full, name) => {
    const val = values[name]?.trim();
    return val ? val : full;
  });
}

// Tìm kiếm toàn cục không phân biệt dấu tiếng Việt, hỗ trợ nhiều từ khoá và xếp hạng kết quả
export function searchCommands(data, rawQuery) {
  const tokens = normalizeText(rawQuery).trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || !data) return null;

  const scored = [];
  for (const cat of data.categories) {
    const normCat = normalizeText(cat.name);
    for (const c of cat.commands) {
      const normCmd = normalizeText(c.cmd);
      const normDesc = normalizeText(c.desc);
      const haystack = `${normCmd} ${normDesc} ${normCat}`;
      if (!tokens.every((t) => haystack.includes(t))) continue;

      let score = c.pinned ? 5 : 0;
      for (const t of tokens) {
        if (normCmd.startsWith(t)) score += 30;
        else if (normCmd.includes(t)) score += 20;
        if (normCat.includes(t)) score += 10;
        if (normDesc.includes(t)) score += 5;
      }
      scored.push({
        score,
        item: { ...c, category: cat.name, categoryId: cat.id, icon: cat.icon },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 50).map((s) => s.item);
}

// Tách chuỗi thành các đoạn thường / khớp từ khoá (hỗ trợ cả từ khoá không dấu)
export function highlightSegments(text = "", rawQuery = "") {
  const tokens = normalizeText(rawQuery).trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || !text) return [{ text, match: false }];

  const chars = Array.from(text);
  const origIndices = [];
  let normStr = "";

  chars.forEach((ch, idx) => {
    const n = normalizeText(ch);
    for (let k = 0; k < n.length; k += 1) {
      normStr += n[k];
      origIndices.push(idx);
    }
  });

  const matched = new Array(chars.length).fill(false);
  for (const token of tokens) {
    let from = 0;
    while (from <= normStr.length - token.length) {
      const found = normStr.indexOf(token, from);
      if (found === -1) break;
      for (let p = found; p < found + token.length; p += 1) {
        matched[origIndices[p]] = true;
      }
      from = found + 1;
    }
  }

  const segments = [];
  let current = "";
  let currentMatch = matched[0] || false;
  for (let i = 0; i < chars.length; i += 1) {
    if (matched[i] === currentMatch) {
      current += chars[i];
    } else {
      segments.push({ text: current, match: currentMatch });
      current = chars[i];
      currentMatch = matched[i];
    }
  }
  if (current) segments.push({ text: current, match: currentMatch });
  return segments;
}

// Gộp dữ liệu mới (từ file JSON hoặc bộ lệnh mẫu mới) vào dữ liệu hiện có mà không ghi đè lệnh cá nhân
export function mergeCheatsheetData(current, incoming) {
  const normalizedIncoming = validateImportData(incoming);
  const usedUids = new Set();
  const categories = current.categories.map((cat) => ({
    ...cat,
    commands: cat.commands.map((c) => {
      const uid = c.uid || makeId();
      usedUids.add(uid);
      return { ...c, uid };
    }),
  }));

  const byId = new Map(categories.map((c) => [c.id, c]));
  let addedCategories = 0;
  let addedCommands = 0;

  function freshUid(candidate) {
    if (candidate && !usedUids.has(candidate)) {
      usedUids.add(candidate);
      return candidate;
    }
    let next = makeId();
    while (usedUids.has(next)) next = makeId();
    usedUids.add(next);
    return next;
  }

  for (const incCat of normalizedIncoming.categories) {
    const existingCat = byId.get(incCat.id);
    if (!existingCat) {
      if (categories.length >= 100) continue;
      const newCommands = incCat.commands.map((c) => ({
        ...c,
        uid: freshUid(c.uid),
      }));
      const clonedCat = { ...incCat, commands: newCommands };
      categories.push(clonedCat);
      byId.set(clonedCat.id, clonedCat);
      addedCategories += 1;
      addedCommands += newCommands.length;
    } else {
      const existingCmdSet = new Set(
        existingCat.commands.map((c) => c.cmd.trim().replace(/\s+/g, " "))
      );
      for (const incCmd of incCat.commands) {
        const key = incCmd.cmd.trim().replace(/\s+/g, " ");
        if (!existingCmdSet.has(key)) {
          existingCmdSet.add(key);
          existingCat.commands.push({
            ...incCmd,
            uid: freshUid(incCmd.uid),
          });
          addedCommands += 1;
        }
      }
    }
  }

  return {
    data: { categories },
    addedCategories,
    addedCommands,
  };
}

