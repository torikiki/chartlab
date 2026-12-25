from http.client import HTTPConnection
from pathlib import Path
from threading import Thread
import unittest

import ChartLab


class LauncherTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = Path(ChartLab.__file__).with_name("index.html").read_bytes()
        cls.server = ChartLab.ThreadingHTTPServer(
            (ChartLab.HOST, 0), ChartLab.handler_for(cls.app)
        )
        cls.addClassCleanup(cls.server.server_close)
        Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.server.shutdown)

    def request(self, path, method="GET", host=f"{ChartLab.HOST}:{ChartLab.PORT}"):
        conn = HTTPConnection(*self.server.server_address, timeout=5)
        self.addCleanup(conn.close)
        conn.request(method, path, headers={"Host": host})
        response = conn.getresponse()
        return response.status, response.headers, response.read()

    def test_serve_standalone_app(self):
        status, headers, body = self.request("/")
        self.assertEqual(status, 200)
        self.assertEqual(headers.get_content_type(), "text/html")
        self.assertTrue(body == self.app)
        self.assertIn(b'id="startDemo"', body)

    def test_head(self):
        status, headers, body = self.request("/", "HEAD")
        self.assertEqual(status, 200)
        self.assertEqual(int(headers["Content-Length"]), len(self.app))
        self.assertEqual(body, b"")

    def test_only_serve_the_app(self):
        self.assertEqual(self.request("/ChartLab.py")[0], 404)
        self.assertEqual(self.request("/", host="example.org")[0], 404)
