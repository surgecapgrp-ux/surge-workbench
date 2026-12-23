"""Origin rules of mac_ocr_server.py (security review finding 2) and its ?dpi= pages, with fake OCR workers.

Run from exparsed/: python3 -m unittest tests/test_mac_ocr_server.py. Synthetic bytes only; Vision never runs.
"""
import importlib.util, json, threading, unittest, urllib.error, urllib.request
from unittest import mock
from http.server import ThreadingHTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location("mac_ocr_server", Path(__file__).parents[1] / "mac_ocr_server.py")
srv_mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(srv_mod)


class FakeWorker:  # snip:safe — stands in for the Swift helper, which only builds on macOS
    """An older helper: it reads "caps" as an image path and answers an error. Records every command."""
    CAPS = {"error": "could not decode the page image"}

    def __init__(self):
        self.cmds = []

    def ask(self, cmd):
        self.cmds.append(cmd)
        return {"pages": 1} if cmd.startswith("count") else {"lines": ["SYNTHETIC LINE"], "secs": 0}

    def caps(self):
        self.cmds.append("caps")
        return dict(self.CAPS)

    def recognize(self, path):
        return {"lines": ["SYNTHETIC"], "secs": 0}

    def pages_asked(self):
        return [c for c in self.cmds if c.startswith("pdf")]


class CapsWorker(FakeWorker):  # snip:safe — a helper that draws pages at 150 to 450 dpi
    CAPS = {"dpi": [150, 450]}


def serve(worker):
    store = srv_mod.PdfStore.__new__(srv_mod.PdfStore)  # skip the sweep thread
    store.lock, store.files = threading.Lock(), {}
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), srv_mod.make_handler(worker, store))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def call(base, method, path, origin=None, data=None):
    h = {"Origin": origin} if origin else {}
    r = urllib.request.Request(base + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r) as x:
            return x.status, x.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


class OriginRules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        store = srv_mod.PdfStore.__new__(srv_mod.PdfStore)  # skip the sweep thread
        store.lock, store.files = threading.Lock(), {}
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), srv_mod.make_handler(FakeWorker(), store))
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def req(self, method, path, origin=None, data=None):
        h = {"Origin": origin} if origin else {}
        r = urllib.request.Request(self.base + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(r) as x:
                return x.status, x.headers.get("Access-Control-Allow-Origin"), x.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Access-Control-Allow-Origin"), b""

    def test_null_origin_is_refused(self):
        # Any web page can send Origin "null" from a sandboxed iframe or a data: URL.
        for method, path, data in (("POST", "/pdf", b"%PDF-1.4"), ("GET", "/health", None)):
            status, allow, _ = self.req(method, path, "null", data)
            self.assertEqual((status, allow), (403, None), path)

    def test_null_origin_preflight_gets_no_permission(self):
        self.assertIsNone(self.req("OPTIONS", "/pdf", "null")[1])

    def test_other_website_is_refused(self):
        self.assertEqual(self.req("POST", "/pdf", "https://evil.example", b"%PDF-1.4")[:2], (403, None))

    def test_page_served_by_this_server_can_ocr(self):
        origin = "http://127.0.0.1:8091"
        status, allow, body = self.req("POST", "/pdf", origin, b"%PDF-1.4 synthetic")
        self.assertEqual((status, allow), (200, origin))
        pid = json.loads(body)["id"]
        status, _, body = self.req("GET", f"/pdf/{pid}/0", origin)
        self.assertEqual((status, json.loads(body)["lines"]), (200, ["SYNTHETIC LINE"]))

    def test_other_hostname_is_refused(self):
        # DNS rebinding: a page at attacker.example re-pointed to 127.0.0.1 is same-origin, so its GETs carry
        # no Origin header. The Host header still names attacker.example (security re-review finding 1).
        import http.client
        port = self.httpd.server_address[1]
        for host in (f"attacker.example:{port}", "attacker.example"):
            c = http.client.HTTPConnection("127.0.0.1", port)
            c.request("GET", "/health", headers={"Host": host})
            self.assertEqual(c.getresponse().status, 403, host)
        for host in (f"localhost:{port}", f"127.0.0.1:{port}", f"[::1]:{port}"):
            c = http.client.HTTPConnection("127.0.0.1", port)
            c.request("GET", "/health", headers={"Host": host})
            self.assertEqual(c.getresponse().status, 200, host)

    def test_served_page_names_this_server(self):
        # The page's Mac OCR default is the server it came from, whatever --port that is. The address is always
        # 127.0.0.1, never copied from the Host header, and no other byte of the page changes.
        import http.client
        page = (Path(srv_mod.HERE) / "exparsed.html").read_bytes()
        self.assertEqual(page.count(srv_mod.PAGE_SERVER_TAG), 1)
        port = self.httpd.server_address[1]
        want = page.replace(srv_mod.PAGE_SERVER_TAG,
                            f'<meta name="mac-ocr-server" content="http://127.0.0.1:{port}">'.encode())
        for host in (f"127.0.0.1:{port}", f"localhost:{port}", "localhost:1"):
            c = http.client.HTTPConnection("127.0.0.1", port)
            c.request("GET", "/exparsed.html", headers={"Host": host})
            r = c.getresponse()
            body = r.read()
            self.assertEqual((r.status, int(r.headers["Content-Length"])), (200, len(want)), host)
            self.assertTrue(body == want, host)

    def test_page_without_the_tag_is_served_unchanged(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d, mock.patch.object(srv_mod, "HERE", d):
            (Path(d) / "exparsed.html").write_bytes(b"<!DOCTYPE html><title>older page</title>")
            self.assertEqual(self.req("GET", "/exparsed.html")[2], b"<!DOCTYPE html><title>older page</title>")

    def test_local_tool_without_origin_still_works(self):
        self.assertEqual(self.req("GET", "/health")[0], 200)


class PageDpi(unittest.TestCase):
    """GET /pdf/<id>/<n>?dpi=<150..450>, with a helper that answers "caps" with that range."""

    def setUp(self):
        self.worker = CapsWorker()
        self.httpd, self.base = serve(self.worker)
        status, body = call(self.base, "POST", "/pdf", data=b"%PDF-1.4 synthetic")
        self.assertEqual(status, 200)
        self.reply = json.loads(body)
        self.pid = self.reply["id"]
        self.path = next(c for c in self.worker.cmds if c.startswith("count")).split("\t")[1]

    def tearDown(self):
        call(self.base, "DELETE", f"/pdf/{self.pid}")  # deletes the temp copy of the synthetic upload
        self.httpd.shutdown()
        self.httpd.server_close()

    def test_upload_and_health_report_the_range(self):
        self.assertEqual(self.reply["dpi"], [150, 450])
        status, body = call(self.base, "GET", "/health")
        self.assertEqual((status, json.loads(body)["dpi"]), (200, [150, 450]))
        self.assertEqual(self.worker.cmds.count("caps"), 2)  # this fake answers each time; Worker asks once

    def test_no_query_sends_the_same_command_as_before(self):
        self.assertEqual(call(self.base, "GET", f"/pdf/{self.pid}/0")[0], 200)
        self.assertEqual(self.worker.pages_asked(), ["pdf\t" + self.path + "\t0"])

    def test_dpi_360_adds_a_fourth_field(self):
        self.assertEqual(call(self.base, "GET", f"/pdf/{self.pid}/2?dpi=360")[0], 200)
        self.assertEqual(self.worker.pages_asked(), ["pdf\t" + self.path + "\t2\t360"])

    def test_bad_dpi_is_refused_before_the_worker(self):
        for q in ("dpi=abc", "dpi=149", "dpi=451", "dpi=1000", "dpi=", "dpi=0360", "dpi=+360", "dpi=%09360",
                  "dpi=360%0A", "dpi=360&dpi=300", "dpi=360&x=1", "x=1", "dpi", "DPI=360"):
            status, body = call(self.base, "GET", f"/pdf/{self.pid}/0?{q}")
            self.assertEqual(status, 400, q)
            self.assertIn("150 to 450", json.loads(body)["error"]["message"], q)
        self.assertEqual(self.worker.pages_asked(), [])

    def test_dpi_from_another_page_or_host_is_refused(self):
        import http.client
        self.assertEqual(call(self.base, "GET", f"/pdf/{self.pid}/0?dpi=360", "null")[0], 403)
        self.assertEqual(call(self.base, "GET", f"/pdf/{self.pid}/0?dpi=360", "https://evil.example")[0], 403)
        c = http.client.HTTPConnection("127.0.0.1", self.httpd.server_address[1])
        c.request("GET", f"/pdf/{self.pid}/0?dpi=360", headers={"Host": "attacker.example"})
        self.assertEqual(c.getresponse().status, 403)
        self.assertEqual(self.worker.pages_asked(), [])


class OlderHelperDpi(unittest.TestCase):
    """A helper without "caps" (built before it): no dpi is advertised and ?dpi= is refused."""

    def test_no_dpi_advertised_and_dpi_refused(self):
        worker = FakeWorker()
        httpd, base = serve(worker)
        try:
            status, body = call(base, "POST", "/pdf", data=b"%PDF-1.4 synthetic")
            reply = json.loads(body)
            self.assertEqual(status, 200)
            self.assertNotIn("dpi", reply)
            self.assertNotIn("dpi", json.loads(call(base, "GET", "/health")[1]))
            status, body = call(base, "GET", f"/pdf/{reply['id']}/0?dpi=360")
            self.assertEqual(status, 400)
            self.assertEqual(worker.pages_asked(), [])
            self.assertEqual(call(base, "GET", f"/pdf/{reply['id']}/0")[0], 200)  # plain pages still read
            self.assertEqual(len(worker.pages_asked()), 1)
        finally:
            call(base, "DELETE", f"/pdf/{reply['id']}")
            httpd.shutdown()
            httpd.server_close()


class FakeProc:  # snip:safe — stands in for the helper process; answers lines in order
    def __init__(self, answers):
        self.answers, self.written, self.killed = list(answers), [], False
        self.stdin, self.stdout = self, self

    def poll(self):
        return None

    def write(self, s):
        self.written.append(s)

    def flush(self):
        pass

    def readline(self):
        return (json.dumps(self.answers.pop(0)) + "\n") if self.answers else ""

    def kill(self):
        self.killed = True


class WorkerCaps(unittest.TestCase):
    """Worker.caps asks the helper once, under its lock, and keeps the answer."""

    def make(self, answers):
        w = srv_mod.Worker()
        procs = []

        def start():
            procs.append(FakeProc(answers))
            w.proc = procs[-1]
        w._start = start
        return w, procs

    def test_caps_is_asked_once(self):
        w, procs = self.make([{"dpi": [150, 450]}])
        self.assertEqual((w.caps(), w.caps()), ({"dpi": [150, 450]}, {"dpi": [150, 450]}))
        self.assertEqual(procs[0].written, ["caps\n"])
        self.assertEqual(srv_mod.helper_dpi(w), [150, 450])

    def test_older_helper_error_is_kept_and_not_retried(self):
        w, procs = self.make([{"error": "could not decode the page image"}])
        self.assertEqual((w.caps(), w.caps()), ({}, {}))
        self.assertEqual((len(procs), procs[0].written, procs[0].killed), (1, ["caps\n"], False))
        self.assertIsNone(srv_mod.helper_dpi(w))

    def test_only_the_exact_range_is_advertised(self):
        for answer in ({"dpi": [150, 600]}, {"dpi": "150-450"}, {"pages": 0}):
            w, _ = self.make([answer])
            self.assertIsNone(srv_mod.helper_dpi(w), answer)

    def test_page_dpi_parses_exactly_one_value(self):
        self.assertIsNone(srv_mod.page_dpi(""))
        self.assertEqual([srv_mod.page_dpi("dpi=150"), srv_mod.page_dpi("dpi=360"), srv_mod.page_dpi("dpi=450")], [150, 360, 450])
        for q in ("dpi=149", "dpi=36O", "dpi=360&", "dpi=0360", "dpi= 360"):
            self.assertRaises(ValueError, srv_mod.page_dpi, q)


class StallProc(FakeProc):  # snip:safe — a helper stuck on a page: says nothing until it is killed
    def __init__(self):
        super().__init__([])
        self.gone = threading.Event()

    def readline(self):
        self.gone.wait(10)
        return ""

    def kill(self):
        self.killed = True
        self.gone.set()


class WorkerBounds(unittest.TestCase):
    """A stalled helper is killed after ASK_TIMEOUT and the next request reads in a fresh one; an oversized
    request or a page the helper refuses is answered 413, and the next /ocr or /pdf still succeeds."""
    PAGE = json.dumps({"image": "data:image/png;base64,AAAA"}).encode()

    def make(self, procs):
        w, started = srv_mod.Worker(), []

        def start():
            started.append(procs.pop(0))
            w.proc = started[-1]
        w._start = start
        return w, started

    def test_stalled_helper_is_restarted_and_the_next_request_reads(self):
        ok = {"lines": ["SYNTHETIC LINE"], "secs": 0}
        w, started = self.make([StallProc(), FakeProc([ok, {"pages": 1}, {"dpi": [150, 450]}, ok])])   # /ocr, count, caps, page
        httpd, base = serve(w)
        try:
            with mock.patch.object(srv_mod, "ASK_TIMEOUT", 0.3):
                code, body = call(base, "POST", "/ocr", data=self.PAGE)
                self.assertEqual(code, 500)
                self.assertIn(b"restarted", body)
                self.assertTrue(started[0].killed)
                self.assertEqual(call(base, "POST", "/ocr", data=self.PAGE)[0], 200)
                code, body = call(base, "POST", "/pdf", data=b"%PDF-1.4 synthetic")
                self.assertEqual((code, json.loads(body)["pages"]), (200, 1))
                self.assertEqual(call(base, "GET", f"/pdf/{json.loads(body)['id']}/0")[0], 200)
                self.assertEqual(len(started), 2)
                self.assertTrue(w.lock.acquire(blocking=False))
                w.lock.release()
        finally:
            httpd.shutdown()
            httpd.server_close()

    def test_oversized_input_is_refused_and_the_next_request_reads(self):
        ok = {"lines": ["SYNTHETIC LINE"], "secs": 0}
        w, started = self.make([FakeProc([{"error": "page image too large", "refused": True}, ok, {"pages": 1}, {}])])   # refused, /ocr, count, caps
        httpd, base = serve(w)
        try:
            with mock.patch.object(srv_mod, "MAX_BODY_BYTES", len(self.PAGE)), mock.patch.object(srv_mod, "MAX_PDF_BYTES", 32):
                self.assertEqual(call(base, "POST", "/ocr", data=self.PAGE + b" " * 64)[0], 413)
                self.assertEqual(call(base, "POST", "/pdf", data=b"%PDF" + b" " * 64)[0], 413)
                self.assertEqual(call(base, "POST", "/ocr", data=self.PAGE)[0], 413)   # the helper refused the page: no restart
                self.assertEqual(call(base, "POST", "/ocr", data=self.PAGE)[0], 200)
                self.assertEqual(call(base, "POST", "/pdf", data=b"%PDF-1.4 synthetic")[0], 200)
                self.assertEqual((len(started), started[0].killed), (1, False))
        finally:
            httpd.shutdown()
            httpd.server_close()


class ListensOnThisMacOnly(unittest.TestCase):
    """main() must bind 127.0.0.1. Bound to 0.0.0.0, anyone on the office network could post statement PDFs."""

    def test_main_binds_loopback(self):
        bound = []

        class Recorder(ThreadingHTTPServer):
            def serve_forever(self, *a):
                bound.append(self.server_address[0])  # return at once: main() then closes the server

        class Store:  # snip:safe — the real PdfStore starts a sweep thread and deletes temp files
            remove_leftovers = staticmethod(lambda: None)

        with mock.patch.object(srv_mod.sys, "platform", "darwin"), \
                mock.patch.object(srv_mod.sys, "argv", ["mac_ocr_server.py", "--port", "0"]), \
                mock.patch.object(srv_mod, "build_helper", lambda: None), \
                mock.patch.object(srv_mod, "Worker", FakeWorker), \
                mock.patch.object(srv_mod, "PdfStore", Store), \
                mock.patch.object(srv_mod, "ThreadingHTTPServer", Recorder), \
                mock.patch("builtins.print"):
            t = threading.Thread(target=srv_mod.main, daemon=True)
            t.start()
            t.join(10)  # a server class this test does not intercept would block here, not hang CI
        self.assertFalse(t.is_alive(), "main() did not return: it started a server this test does not intercept")
        self.assertEqual(bound, ["127.0.0.1"])


if __name__ == "__main__":
    unittest.main()
