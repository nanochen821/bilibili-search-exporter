const el = id => document.getElementById(id);
let tabId;
async function send(type, extra = {}) {
  const result = await chrome.runtime.sendMessage({type, tabId, ...extra});
  if (result.error) throw new Error(result.error);
  return result;
}
async function refresh() {
  if (!tabId) return;
  try {
    const {job} = await send("status");
    el("status").textContent = job ? (job.note || "") + "｜已完成 " + job.completed + "/" + job.limit + " 頁，" + job.rows.length + " 部" : "尚未開始。";
    el("start").disabled = job?.status === "running" || job?.ocr?.status === "running";
    const partial = job?.status === "stopped" && job.rows.length && !job.ocr;
    el("retry").hidden = !partial && !["unavailable", "partial"].includes(job?.ocr?.status);
    el("retry").textContent = partial ? "辨識已收集封面" : "重試辨識";
    el("stop").disabled = job?.status !== "running";
    el("export").disabled = !job?.rows.length;
  } catch (error) { el("status").textContent = error.message; }
}
async function action(type, extra) {
  try { await send(type, extra); await refresh(); }
  catch (error) { el("status").textContent = error.message; }
}
(async () => {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  if (!tab?.url?.startsWith("https://search.bilibili.com/")) {
    el("status").textContent = "請先開啟 B 站搜尋結果頁。";
    for (const id of ["start","stop","export"]) el(id).disabled = true;
    return;
  }
  tabId = tab.id;
  el("start").onclick = () => action("start", {pages:Number(el("pages").value)});
  el("stop").onclick = () => action("stop");
  el("export").onclick = () => action("export");
  el("retry").onclick = () => action("retryOcr");
  await refresh();
  setInterval(refresh, 1000);
})().catch(error => { el("status").textContent = error.message; });
