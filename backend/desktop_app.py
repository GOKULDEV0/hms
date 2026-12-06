"""Entry point for the packaged desktop app: runs the API server in the
background and shows it in a native window. This is what gets built into
the single .exe (see build_exe.py)."""
import socket
import threading
import time

import uvicorn
import webview

from app.main import app

HOST = "127.0.0.1"


def _free_port(preferred: int) -> int:
    for port in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex((HOST, port)) != 0:
                return port
    return preferred


def _run_server(port: int):
    uvicorn.run(app, host=HOST, port=port, log_level="warning")


def _wait_until_ready(port: int, timeout: float = 15.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex((HOST, port)) == 0:
                return True
        time.sleep(0.2)
    return False


def main():
    port = _free_port(8111)
    server_thread = threading.Thread(target=_run_server, args=(port,), daemon=True)
    server_thread.start()
    _wait_until_ready(port)

    webview.create_window(
        "Hotel Management System",
        f"http://{HOST}:{port}/",
        width=1280,
        height=820,
        min_size=(1000, 650),
    )
    webview.start(gui="edgechromium")


if __name__ == "__main__":
    main()
