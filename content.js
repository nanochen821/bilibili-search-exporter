(() => {
  "use strict";
  const core = globalThis.BiliExportCore;
  let active = false;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function rpc(type, extra = {}) {
    const response = await chrome.runtime.sendMessage({type, ...extra});
    if (response?.error) throw new Error(response.error);
    return response;
  }
  async function current() { return (await rpc("readJob")).job; }
  async function save(job) { return (await rpc("writeJob", {job})).accepted; }
  function readCards() {
    let cards = [...document.querySelectorAll(".bili-video-card")];
    if (!cards.length) cards = [...document.querySelectorAll(".video-item")];
    return cards.map(card => {
      const titleElement = card.querySelector(".bili-video-card__info--tit, .video-name, .title");
      const links = [...card.querySelectorAll("a[href]")];
      const link = (titleElement?.closest("a[href]") && core.videoUrl(titleElement.closest("a[href]").href))
        ? titleElement.closest("a[href]") : links.find(a => core.videoUrl(a.href));
      const author = card.querySelector(".bili-video-card__info--author, .up-name, .upname");
      const title = titleElement?.getAttribute("title") || titleElement?.textContent || link?.getAttribute("title") || "";
      const image = card.querySelector(".bili-video-card__cover img, .bili-video-card__image img, img");
      const coverUrl = [image?.getAttribute("data-src"), image?.currentSrc, image?.getAttribute("src")]
        .map(core.coverUrl).find(Boolean) || "";
      return {title:title.trim(), author:(author?.textContent || "").trim(), url:link?.href || "", coverUrl};
    }).filter(row => core.videoUrl(row.url) && row.title);
  }
  function signature(rows) { return rows.map(r => core.videoUrl(r.url)).join("|"); }
  function nextButton() {
    const containers = [...document.querySelectorAll(".vui_pagenation, .vui_pagination, .pagination, [class*='pagination']")];
    for (const container of containers) {
      const candidates = [...container.querySelectorAll("button, a, [role='button'], .vui_pagenation--btn-side")];
      const next = candidates.find(el => /下一[页頁]|下[页頁]|next/i.test(
        [el.textContent, el.getAttribute("aria-label"), el.getAttribute("title")].join(" ")));
      if (next) {
        if (next.disabled || next.getAttribute("aria-disabled") === "true" || /disabled/.test(next.className)) return null;
        return next;
      }
    }
    return null;
  }
  async function waitForCards(oldSignature = "", jobId) {
    const end = Date.now() + 30000;
    while (Date.now() < end) {
      const live = await current();
      if (live?.status !== "running" || live.id !== jobId) return null;
      const rows = readCards();
      if (rows.length && signature(rows) !== oldSignature) {
        // Let the author labels and the rest of the result list render.
        await sleep(700);
        const settled = readCards();
        if (settled.length && signature(settled) !== oldSignature) return settled;
      }
      await sleep(400);
    }
    throw new Error(oldSignature ? "翻頁後結果未更新，已保留目前資料。" : "找不到影片結果；請確認搜尋頁已載入，或網站版面是否已更新。");
  }
  async function finish(job, note) {
    job.status = "done"; job.note = note; job.pending = null;
    if (await save(job) && job.rows.length) {
      try { await rpc("complete"); } catch { /* Manual export remains available. */ }
    }
  }
  async function run() {
    if (active) return;
    active = true;
    let job;
    try {
      job = await current();
      if (job?.status !== "running") return;
      while (job?.status === "running") {
        const rows = await waitForCards(job.pending?.signature || "", job.id);
        if (!rows) return;
        job.rows = core.mergeRows(job.rows, rows);
        job.completed += 1;
        job.pending = null;
        job.note = "正在收集";
        if (!await save(job)) return;
        if (job.completed >= job.limit) { await finish(job, "已完成"); return; }
        await sleep(2500);
        const live = await current();
        if (live?.status !== "running" || live.id !== job.id) return;
        const next = nextButton();
        if (!next) { await finish(job, "沒有下一頁，收集已結束"); return; }
        job.pending = {signature:signature(rows)};
        job.note = "等待下一頁";
        if (!await save(job)) return;
        next.click();
        // Full-page navigation starts a new content script. SPA navigation stays here.
        await sleep(500);
        job = await current();
      }
    } catch (error) {
      if (job) {
        job.status = "error"; job.note = String(error.message || error);
        await save(job).catch(() => {});
      }
    } finally {
      active = false;
      const live = await current().catch(() => null);
      if (live?.status === "running" && live.id !== job?.id) void run();
    }
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === "run") { respond({ok:true}); void run(); }
  });
  void run().catch(() => {});
})();
