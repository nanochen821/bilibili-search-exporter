const test = require("node:test");
const assert = require("node:assert/strict");
const {coverUrl, mergeRows, csv} = require("./core.js");
test("only Bilibili cover CDN URLs are accepted", () => {
  assert.equal(coverUrl("//i0.hdslb.com/bfs/archive/test.jpg"), "https://i0.hdslb.com/bfs/archive/test.jpg");
  assert.equal(coverUrl("https://i0.hdslb.com.evil.test/bfs/a"), "");
  assert.equal(coverUrl("https://127.0.0.1/bfs/a"), "");
  assert.equal(coverUrl("data:image/png;base64,AA"), "");
});
test("cover and OCR text survive CSV export", () => {
  const rows = mergeRows([], [{title:"測試", author:"作者", url:"https://www.bilibili.com/video/BV123",
    coverUrl:"//i0.hdslb.com/bfs/a"}]);
  assert.equal(rows[0].coverUrl, "https://i0.hdslb.com/bfs/a");
  rows[0].coverText = "封面文字"; rows[0].ocrStatus = "完成";
  assert.ok(csv(rows).includes('"封面文字"'));
  assert.ok(csv(rows).includes('"封面網址"'));
});
