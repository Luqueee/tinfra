import asyncio
from pathlib import Path

from nestlet import Machine, Network

SAMPLE = Path(__file__).parent / "sample"


async def step(machine: Machine, label: str, command: str) -> None:
    result = await machine.exec(f"cd /work && {command}", timeout=300, max_output_bytes=256 * 1024)
    if result.exit_code != 0:
        output = (result.stdout + result.stderr).decode(errors="replace")
        raise RuntimeError(f"{label} failed with {result.exit_code}\n{output}")
    print(f"{label}: ok")


async def main() -> None:
    # NAT lets npm download packages. It also lets the guest reach your local network.
    async with Machine.start(image="node:22-alpine", network=Network.nat()) as machine:
        # Upload the files one by one: a parent directory must exist first.
        await machine.exec("mkdir -p /work/src /work/test")
        for file in ("package.json", "build.js", "src/durations.js", "test/durations.test.js"):
            await machine.files.upload(SAMPLE / file, f"/work/{file}")

        await step(machine, "install", "npm install --no-audit --no-fund")
        await step(machine, "build", "npm run build")
        await step(machine, "test", "npm test")

        artifact = await machine.files.read("/work/dist/durations.json")
        Path("durations.json").write_bytes(artifact)
        print(artifact.decode(), end="")


asyncio.run(main())
