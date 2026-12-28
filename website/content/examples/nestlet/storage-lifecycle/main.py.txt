import asyncio
import tempfile
from pathlib import Path

import nestlet
from nestlet import Machine, Mount


async def sh(machine: Machine, command: str) -> str:
    result = await machine.exec(command)
    if result.exit_code != 0:
        raise RuntimeError(f"{command}: {result.stderr.decode()}")
    return result.stdout.decode()


async def main() -> None:
    # A volume is a host directory that machines can mount.
    with tempfile.TemporaryDirectory(prefix="nestlet-volume-") as directory:
        async with nestlet.connect() as client:
            await client.volumes.create("docs-data", path=directory)
            try:
                async with client.machines.start(image="alpine", mounts=[Mount("docs-data", "/data")]) as machine:
                    await sh(machine, 'echo "in the volume" > /data/report.txt')
                    await sh(machine, 'echo "on the machine disk" > /root/notes.txt')
                    # A disk snapshot holds the machine disk, not the mounted volumes.
                    await machine.snapshot("docs-storage")
                # The machine and its disk are destroyed here.

                print("host:", (Path(directory) / "report.txt").read_text(), end="")
                try:
                    async with client.machines.start(snapshot="docs-storage") as copy:
                        print("snapshot:", await sh(copy, "cat /root/notes.txt"), end="")
                        print("snapshot:", await sh(copy, 'test -e /data/report.txt || echo "no volume data"'), end="")
                finally:
                    # A disk snapshot stays until you remove it.
                    await client.snapshots.remove("docs-storage")
            finally:
                # Removing a volume only forgets it. The directory is yours to delete.
                await client.volumes.remove("docs-data")


asyncio.run(main())
