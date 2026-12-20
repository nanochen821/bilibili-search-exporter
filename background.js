importScripts("core.js");
const key = id => "job:" + id;
async function get(id) { return (await chrome.storage.local.get(key(id)))[key(id)] || null; }
async function put(id, job) { await chrome.storage.local.set({[key(id)]: job}); }
async function download(id) {
  const job = await get(id);
  if (!job || !job.rows.length) throw new Error("目前沒有可匯出的影片。");
  const data = "data:text/csv;charset=utf-8," + encodeURIComponent(BiliExportCore.csv(job.rows));
  await chrome.downloads.download({url:data, filename:"bilibili-search-" + new Date().toISOString().replace(/[:.]/g,"-") + ".csv", saveAs:true});
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  (async () => {
    if (message.type === "tabId") return {id:sender.tab?.id};
    const id = sender.tab?.id ?? message.tabId;
    if (!Number.isInteger(id)) throw new Error("找不到搜尋分頁。");
    if (message.type === "status") return {job:await get(id)};
    if (message.type === "start") {
      const previous = await get(id);
      if (previous?.status === "running") throw new Error("此分頁正在執行。");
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
