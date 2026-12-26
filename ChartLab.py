from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import errno, os, sys, webbrowser
from pathlib import Path
from urllib.parse import urlsplit

HOST = "127.0.0.1"
PORT = 8765
URL = f"http://{HOST}:{PORT}/"

class Server(ThreadingHTTPServer):
    # On Windows, address reuse lets a second launcher start while an older one
    # keeps answering the browser. Elsewhere it only allows a quick restart.
    allow_reuse_address = sys.platform != "win32"

def open_server(data):
    try:
        return Server((HOST, PORT), handler_for(data))
    except OSError as exc:
        if exc.errno != errno.EADDRINUSE:
            raise
        raise RuntimeError(
            f"{URL} is already in use, probably by another ChartLab window.\n"
            "Close that window, then start ChartLab again."
        ) from exc

def handler_for(data):
    class Chart(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(8)

        def do_HEAD(self):
            if self.headers.get("Host") != f"{HOST}:{PORT}" or urlsplit(self.path).path != "/":
                self.send_error(404)
                return False
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            return True

        def do_GET(self):
            if self.do_HEAD():
                self.wfile.write(data)

        def log_message(self, *args):
            pass
    return Chart

def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("index.html")
    if path.suffix.lower() != ".html":
        raise ValueError("Select your ChartLab .html file.")
    data = path.read_bytes()
    with open_server(data) as server:
        print("ChartLab | Local replay", path, URL, "Keep this window open. Press Ctrl+C to stop.", sep="\n",flush=True)
        try:
            if sys.platform == "win32":
                os.startfile("microsoft-edge:" + URL)
            else:
                webbrowser.open(URL)
        except OSError:
            print("Open the address above manually.")
        server.serve_forever()

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        print("Could not start ChartLab:", exc)
        sys.exit(1)
