import asyncio

from nestlet import Machine, TerminalSize


async def main() -> None:
    async with Machine.start(image="alpine") as machine:
        # exec waits for the command and returns its output. A nonzero exit is a result, not an error.
        failed = await machine.exec(["ls", "/missing"])
        print("exit code:", failed.exit_code)
        print(failed.stderr.decode(), end="")

        # spawn streams output while the process runs.
        script = 'for i in 1 2 3; do echo "line $i"; sleep 0.2; done'
        async with machine.spawn(["sh", "-c", script]) as counter:
            async for chunk in counter.stdout:
                print(chunk.decode(), end="")
            print("counter:", (await counter.wait()).exit_code)

        # Standard input.
        async with machine.spawn(["tr", "a-z", "A-Z"], stdin=True) as upper:
            await upper.stdin.write(b"typed on the host\n")
            await upper.stdin.close()
            print((await upper.stdout.read()).decode(), end="")

        # A pseudo-terminal, with its size.
        async with machine.spawn(["stty", "size"], terminal=TerminalSize(rows=30, cols=100)) as terminal:
            print((await terminal.stdout.read()).decode(), end="")


asyncio.run(main())
