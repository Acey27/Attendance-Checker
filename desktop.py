import os
import threading
import time
import webbrowser
from pathlib import Path

from werkzeug.serving import make_server


class FlaskServer(threading.Thread):
    def __init__(self, host, port):
        super().__init__(daemon=True)
        from app import app

        self.server = make_server(host, port, app)
        self.context = app.app_context()
        self.context.push()

    def run(self):
        self.server.serve_forever()

    def shutdown(self):
        self.server.shutdown()
        self.context.pop()


def main():
    data_dir = Path(
        os.environ.get(
            "LOCALAPPDATA",
            str(Path.home() / "AppData" / "Local"),
        )
    ) / "Attendance Checker"
    data_dir.mkdir(parents=True, exist_ok=True)
    os.environ["ATTENDANCE_DATA_DIR"] = str(data_dir)

    server = FlaskServer("127.0.0.1", 5000)
    server.start()
    url = "http://127.0.0.1:5000"

    for _ in range(50):
        try:
            if webbrowser.open(url):
                break
        except OSError:
            pass
        time.sleep(0.1)

    try:
        while server.is_alive():
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
