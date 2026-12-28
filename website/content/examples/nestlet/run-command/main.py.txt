import asyncio

from nestlet import Machine


async def main() -> None:
    # Leaving the block destroys the machine, also on an exception.
    async with Machine.start(image="alpine") as machine:
        result = await machine.exec('echo "hello from $(uname -s) $(uname -m)"', timeout=30)
        if result.exit_code != 0:
            raise RuntimeError(f"command failed with {result.exit_code}: {result.stderr.decode()}")
        print(result.stdout.decode(), end="")


asyncio.run(main())
