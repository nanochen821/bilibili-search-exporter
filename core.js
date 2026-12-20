(function (root) {
  "use strict";
  function videoUrl(value) {
    try {
      const url = new URL(value, "https://search.bilibili.com/");
      if (!["www.bilibili.com", "bilibili.com"].includes(url.hostname)) return "";
      const match = url.pathname.match(/^\/video\/(BV[0-9A-Za-z]+|av\d+)\/?$/i);
      return match ? "https://www.bilibili.com/video/" + match[1] : "";
    } catch { return ""; }
  }
  function coverUrl(value) {
    try {
      if (!value) return "";
      const url = new URL(value.startsWith("//") ? "https:" + value : value);
      if (url.protocol === "http:") url.protocol = "https:";
      return url.protocol === "https:" && !url.username && !url.password && !url.port &&
        /^(?:i[0-9]|s[0-9])\.hdslb\.com$/.test(url.hostname) && url.pathname.startsWith("/bfs/")
        ? url.href : "";
    } catch { return ""; }
  }
  function mergeRows(existing, incoming) {
    const rows = existing.slice();
    const seen = new Set(rows.map(row => row.url));
    for (const item of incoming) {
      const url = videoUrl(item.url);
      const title = String(item.title || "").trim();
      if (!url || !title || seen.has(url)) continue;
      seen.add(url);
      const row = {title, author: String(item.author || "").trim(), url};
      const cover = coverUrl(item.coverUrl);
      if (cover) row.coverUrl = cover;
      rows.push(row);
    }
    return rows;
  }
  function csv(rows) {
    function cell(value) {
      let s = String(value ?? "");
      // Prevent spreadsheet formulas from being interpreted as commands.
      if (/^[\s]*[=+\-@\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return "\uFEFF" + [["標題", "作者", "URL", "封面文字", "封面網址", "辨識狀態"], ...rows.map(r => [r.title, r.author, r.url, r.coverText, r.coverUrl, r.ocrStatus])]
      .map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
  }
  const api = {videoUrl, coverUrl, mergeRows, csv};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BiliExportCore = api;
})(globalThis);
