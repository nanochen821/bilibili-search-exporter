importScripts("core.js");
const key = id => "job:" + id;
const endpoint = "http://127.0.0.1:8765";
const checks = new Map();
async function get(id) { return (await chrome.storage.local.get(key(id)))[key(id)] || null; }
async function put(id, job) { await chrome.storage.local.set({[key(id)]: job}); }
async function download(id) {
  const job = await get(id);
  if (!job?.rows.length) throw new Error("目前沒有可匯出的影片。");
  const data = "data:text/csv;charset=utf-8," + encodeURIComponent(BiliExportCore.csv(job.rows));
  await chrome.downloads.download({url:data, filename:"bilibili-search-" + new Date().toISOString().replace(/[:.]/g,"-") + ".csv", saveAs:true});
}
async function ocr(path, body) {
  const response = await fetch(endpoint + path, {
    method:body ? "POST" : "GET",
    headers:{"X-Bili-OCR":"1", ...(body ? {"Content-Type":"application/json"} : {})},
    ...(body ? {body:JSON.stringify(body)} : {}),
    signal:AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error("本機 OCR 服務回應錯誤。");
  return response.json();
}
async function beginOcr(id) {
  const job = await get(id);
  if (!job?.rows.length || job.ocr?.status === "running") return;
  const indices = [];
  job.rows.forEach((row, i) => {
    row.coverText = "";
    row.ocrStatus = row.coverUrl ? "待辨識" : "無封面";
    if (row.coverUrl) indices.push(i);
  });
  if (!indices.length) {
    job.ocr = {status:"done"};
    job.note = "沒有可辨識的封面，仍可匯出。";
    await put(id, job);
    await download(id);
    return;
  }
  try {
    const health = await ocr("/health");
    if (health.service !== "bilibili-cover-ocr" || health.version !== 1) throw new Error("服務版本不符。");
    const result = await ocr("/jobs", {urls:indices.map(i => job.rows[i].coverUrl)});
    job.ocr = {status:"running", id:result.id, indices, completed:0};
    job.note = "正在辨識封面，首次可能需要下載模型。";
    await put(id, job);
    await chrome.alarms.create("ocr-poll", {periodInMinutes:0.5});
  } catch {
    job.ocr = {status:"unavailable"};
    job.note = "請執行 start-ocr.cmd，再按「重試辨識」。也可直接匯出。";
    await put(id, job);
  }
}
async function syncOcr(id) {
  if (checks.has(id)) return checks.get(id);
  const task = (async () => {
    const job = await get(id);
    if (job?.ocr?.status !== "running") return;
    try {
      const result = await ocr("/jobs/" + job.ocr.id);
      job.ocr.completed = result.completed;
      job.note = "封面辨識 " + result.completed + "/" + job.ocr.indices.length + "（首次可能較久）";
      if (result.status === "done") {
        result.results.forEach((item, n) => {
          const row = job.rows[job.ocr.indices[n]];
          if (row) { row.coverText = item.text; row.ocrStatus = item.status === "ok" ? "完成" : "失敗"; }
        });
        const failed = job.rows.filter(row => row.ocrStatus === "失敗").length;
        job.ocr = {status:failed ? "partial" : "done"};
        job.note = failed ? "辨識結束，" + failed + " 張失敗，可重試辨識。" : "封面辨識完成，可匯出 CSV。";
        await put(id, job);
        try { await download(id); } catch { /* Manual export remains available. */ }
      } else await put(id, job);
    } catch {
      job.ocr = {status:"unavailable"};
      job.note = "OCR 服務已中斷。請啟動服務後重試辨識。";
      await put(id, job);
    }
  })();
  checks.set(id, task);
  try { await task; } finally { checks.delete(id); }
}
chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== "ocr-poll") return;
  const all = await chrome.storage.local.get(null);
  const ids = Object.entries(all).filter(([k,v]) => k.startsWith("job:") && v.ocr?.status === "running").map(([k]) => Number(k.slice(4)));
  if (!ids.length) { await chrome.alarms.clear("ocr-poll"); return; }
  await Promise.all(ids.map(syncOcr));
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  (async () => {
    const id = sender.tab?.id ?? message.tabId;
    if (!Number.isInteger(id)) throw new Error("找不到搜尋分頁。");
    if (message.type === "status") return {job:await get(id)};
    if (message.type === "start") {
      const previous = await get(id);
      if (previous?.status === "running" || previous?.ocr?.status === "running") throw new Error("此分頁正在執行。");
      const pages = Number(message.pages);
      if (!Number.isInteger(pages) || pages < 1 || pages > 100) throw new Error("頁數須為 1 至 100。");
      await put(id, {id:crypto.randomUUID(), status:"running", limit:pages, completed:0, rows:[], pending:null, note:"準備收集"});
      try { await chrome.tabs.sendMessage(id, {type:"run"}); }
      catch (error) {
        const job = await get(id);
        await put(id, {...job, status:"error", note:"請重新整理 B 站搜尋頁後再試。"});
        throw error;
      }
      return {ok:true};
    }
    if (message.type === "stop") {
      const job = await get(id);
      if (job?.status === "running") await put(id, {...job, status:"stopped", note:"已停止，可匯出已收集資料。"});
      return {ok:true};
    }
    if (message.type === "export") { await download(id); return {ok:true}; }
    if (message.type === "complete" && sender.tab) { await beginOcr(id); return {ok:true}; }
    if (message.type === "retryOcr") { await beginOcr(id); return {ok:true}; }
    if (message.type === "readJob" && sender.tab) return {job:await get(id)};
    if (message.type === "writeJob" && sender.tab) {
      const current = await get(id);
      if (current?.status !== "running" || current.id !== message.job.id) return {accepted:false};
      await put(id, message.job);
      return {accepted:true};
    }
    throw new Error("未知操作。");
  })().then(respond, error => respond({error:String(error.message || error)}));
  return true;
});
chrome.tabs.onRemoved.addListener(id => { chrome.storage.local.remove(key(id)); });
