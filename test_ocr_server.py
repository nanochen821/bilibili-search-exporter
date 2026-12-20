import unittest
from unittest.mock import patch
import ocr_server as server


class CoverTests(unittest.TestCase):
    def test_allowed_urls(self):
        self.assertTrue(server.valid_cover("https://i0.hdslb.com/bfs/archive/example.jpg@320w"))
        for url in ["http://i0.hdslb.com/bfs/a", "https://i0.hdslb.com.evil.test/bfs/a",
                    "https://127.0.0.1/bfs/a", "https://i0.hdslb.com@evil.test/bfs/a",
                    "https://i0.hdslb.com/other/a", "https://i0.hdslb.com:1234/bfs/a"]:
            self.assertFalse(server.valid_cover(url), url)

    def test_process_deduplicates_and_preserves_order(self):
        url = "https://i0.hdslb.com/bfs/a"
        server.jobs["test"] = {"results": [], "completed": 0, "status": "running"}
        with patch.object(server, "fetch_cover", return_value=b"image") as fetch, \
             patch.object(server, "recognize", return_value="文字"):
            server.process("test", [url, url, "invalid"])
        result = server.jobs.pop("test")
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(result["status"], "done")
        self.assertEqual(result["completed"], 3)
        self.assertEqual(result["results"][0], {"text": "文字", "status": "ok"})
        self.assertEqual(result["results"][2]["status"], "failed")


if __name__ == "__main__":
    unittest.main()
