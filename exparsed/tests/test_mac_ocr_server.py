"""Origin rules of mac_ocr_server.py (security review finding 2), with a fake OCR worker.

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
    def ask(self, cmd):
        return {"pages": 1} if cmd.startswith("count") else {"lines": ["SYNTHETIC LINE"], "secs": 0}

    def recognize(self, path):
        return {"lines": ["SYNTHETIC"], "secs": 0}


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

    def test_local_tool_without_origin_still_works(self):
        self.assertEqual(self.req("GET", "/health")[0], 200)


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
