"""Loopback-only Bilibili cover OCR service."""
import io
import json
import re
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler

HOST = "127.0.0.1"
PORT = 8765
MAX_IMAGE = 8 * 1024 * 1024
MAX_BODY = 4 * 1024 * 1024
MAX_ITEMS = 5000
jobs = {}
lock = threading.Lock()
engine = None
engine_lock = threading.Lock()


def valid_cover(value):
    if not isinstance(value, str) or len(value) > 2048:
        return False
    try:
        url = urlsplit(value)
        return (url.scheme == "https" and url.port in (None, 443)
                and not url.username and not url.password
                and bool(re.fullmatch(r"(?:i[0-9]|s[0-9])\.hdslb\.com", url.hostname or ""))
                and url.path.startswith("/bfs/"))
    except ValueError:
        return False


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch_cover(url):
    if not valid_cover(url):
        raise ValueError("Unsupported cover URL")
    request = Request(url, headers={"Referer": "https://www.bilibili.com/",
                                    "User-Agent": "Mozilla/5.0"})
    with build_opener(NoRedirect()).open(request, timeout=25) as response:
        data = response.read(MAX_IMAGE + 1)
    if len(data) > MAX_IMAGE:
        raise ValueError("Cover too large")
    return data


def recognize(data):
    global engine
    # Import only when needed so the health endpoint can start quickly.
    import numpy as np
    from PIL import Image
    from paddleocr import PaddleOCR
    with Image.open(io.BytesIO(data)) as image:
        if image.width * image.height > 20_000_000:
            raise ValueError("Image dimensions too large")
        pixels = np.asarray(image.convert("RGB"))[:, :, ::-1].copy()
    with engine_lock:
        if engine is None:
            engine = PaddleOCR(
                lang="ch", ocr_version="PP-OCRv5", device="cpu", enable_mkldnn=False,
                use_doc_orientation_classify=False, use_doc_unwarping=False,
                use_textline_orientation=False)
        results = list(engine.predict(pixels))
    lines = []
    for result in results:
        lines.extend(str(text) for text in result.get("rec_texts", []) if text)
    return " ".join(lines)


def process(job_id, urls):
    cache = {}
    for index, url in enumerate(urls):
        if url not in cache:
            try:
                if not valid_cover(url):
                    raise ValueError("Unsupported cover URL")
                cache[url] = {"text": recognize(fetch_cover(url)), "status": "ok"}
            except Exception as error:
                print("Cover OCR failed:", type(error).__name__, flush=True)
                cache[url] = {"text": "", "status": "failed"}
        with lock:
            jobs[job_id]["results"].append(cache[url])
            jobs[job_id]["completed"] = index + 1
    with lock:
        jobs[job_id]["status"] = "done"


def create_job(urls):
    if not isinstance(urls, list) or not 1 <= len(urls) <= MAX_ITEMS:
        raise ValueError("Invalid number of covers")
    if any(not isinstance(url, str) or len(url) > 2048 for url in urls):
        raise ValueError("Invalid cover URL")
    job_id = uuid.uuid4().hex
    with lock:
        now = time.time()
        for old_id in list(jobs):
            if jobs[old_id]["status"] == "done" and now - jobs[old_id]["created"] > 86400:
                del jobs[old_id]
        if any(job["status"] == "running" for job in jobs.values()):
            raise RuntimeError("Another OCR job is running")
        jobs[job_id] = {"status": "running", "completed": 0, "total": len(urls),
                        "results": [], "created": now}
    threading.Thread(target=process, args=(job_id, urls), daemon=True).start()
    return job_id


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def allowed(self):
        origin = self.headers.get("Origin", "")
        return (self.headers.get("Host") == f"{HOST}:{PORT}"
                and self.headers.get("X-Bili-OCR") == "1"
                and (not origin or bool(re.fullmatch(r"chrome-extension://[a-p]{32}", origin))))

    def reply(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        origin = self.headers.get("Origin", "")
        if re.fullmatch(r"chrome-extension://[a-p]{32}", origin):
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        origin = self.headers.get("Origin", "")
        if self.headers.get("Host") != f"{HOST}:{PORT}" or not re.fullmatch(r"chrome-extension://[a-p]{32}", origin):
            self.send_error(403)
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Bili-OCR")
        self.end_headers()

    def do_GET(self):
        if not self.allowed():
            self.reply(403, {"error": "Forbidden"})
        elif self.path == "/health":
            self.reply(200, {"service": "bilibili-cover-ocr", "version": 1})
        elif re.fullmatch(r"/jobs/[0-9a-f]{32}", self.path):
            with lock:
                job = jobs.get(self.path.rsplit("/", 1)[1])
                result = dict(job) if job else None
            self.reply(200 if result else 404, result or {"error": "Job not found"})
        else:
            self.reply(404, {"error": "Not found"})

    def do_POST(self):
        if not self.allowed() or self.path != "/jobs":
            self.reply(403, {"error": "Forbidden"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= MAX_BODY:
                raise ValueError("Invalid request size")
            data = json.loads(self.rfile.read(size))
            job_id = create_job(data.get("urls"))
            self.reply(202, {"id": job_id})
        except RuntimeError as error:
            self.reply(409, {"error": str(error)})
        except (ValueError, TypeError, AttributeError) as error:
            self.reply(400, {"error": str(error)})


if __name__ == "__main__":
    print(f"Bilibili local OCR running on http://{HOST}:{PORT}", flush=True)
    print("Keep this window open while using cover OCR. Close it to stop.", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
