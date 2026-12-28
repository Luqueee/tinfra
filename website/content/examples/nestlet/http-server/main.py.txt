import asyncio
import time
import urllib.request

from nestlet import Machine, Network


def wait_for_http(url: str, timeout: float) -> str:
    """Polls until the server answers: a forwarded port is open before the service is ready."""
    deadline = time.monotonic() + timeout
    while True:
        try:
            with urllib.request.urlopen(url, timeout=1) as response:
                return response.read().decode()
        except OSError:
            if time.monotonic() > deadline:
                raise
            time.sleep(0.1)


async def main() -> None:
    async with Machine.start(image="python:3.12-alpine", network=Network.nat(), forward=8000) as machine:
        await machine.files.write("/srv/index.html", b"hello from the guest\n")

        # The server ends with this block, before the machine is destroyed.
        async with machine.spawn(["python", "-m", "http.server", "8000", "--directory", "/srv"]):
            assert machine.forward is not None
            url = f"http://127.0.0.1:{machine.forward.port}/"
            # to_thread keeps the event loop serving the machine while urllib blocks.
            print(await asyncio.to_thread(wait_for_http, url, 30), end="")


asyncio.run(main())
