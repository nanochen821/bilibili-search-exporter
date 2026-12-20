const test = require("node:test");
const assert = require("node:assert/strict");
const {videoUrl, mergeRows, csv} = require("./core.js");
test("canonical video links only", () => {
  assert.equal(videoUrl("//www.bilibili.com/video/BV123abc?foo=1"), "https://www.bilibili.com/video/BV123abc");
  assert.equal(videoUrl("https://evil.example/video/BV123abc"), "");
  assert.equal(videoUrl("https://www.bilibili.com.evil.example/video/BV123abc"), "");
  assert.equal(videoUrl("https://www.bilibili.com/video/av123/"), "https://www.bilibili.com/video/av123");
});
test("merge deduplicates and preserves first title", () => {
  const rows = mergeRows([], [
    {title:" 第一部 ",author:"作者",url:"//www.bilibili.com/video/BV123"},
    {title:"重複",url:"https://www.bilibili.com/video/BV123?t=4"},
    {title:"無效",url:"https://example.org/"}]);
  assert.deepEqual(rows, [{title:"第一部",author:"作者",url:"https://www.bilibili.com/video/BV123"}]);
});
test("CSV includes BOM, quotes and formula protection", () => {
  const result = csv([{title:'=SUM("a")',author:"中文",url:"https://example.com"}]);
  assert.ok(result.startsWith("\uFEFF"));
  assert.ok(result.includes('"\'=SUM(""a"")"'));
  assert.ok(result.includes('"中文"'));
});
