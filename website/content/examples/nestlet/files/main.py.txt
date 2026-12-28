import asyncio
import tempfile
from pathlib import Path

from nestlet import Machine


async def main() -> None:
    async with Machine.start(image="alpine") as machine:
        # Write bytes from memory and read them back. Paths are absolute.
        await machine.files.write("/root/note.txt", b"written from memory\n")
        print((await machine.files.read("/root/note.txt")).decode(), end="")

        # Upload a file from the host and make it executable.
        with tempfile.TemporaryDirectory() as directory:
            script = Path(directory) / "hello.sh"
            script.write_text('#!/bin/sh\necho "uploaded script ran"\n')
            await machine.files.upload(script, "/usr/local/bin/hello", mode=0o755)
        print((await machine.exec(["hello"])).stdout.decode(), end="")

        # There is no download-to-disk call: read the bytes and write them yourself.
        await machine.exec("tar -C /root -czf /tmp/result.tar.gz note.txt")
        archive = await machine.files.read("/tmp/result.tar.gz")
        print("archive starts with gzip magic:", archive[:2] == b"\x1f\x8b")


asyncio.run(main())
