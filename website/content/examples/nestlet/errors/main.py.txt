import asyncio

from nestlet import Machine, OperationError


async def show(label, operation) -> None:
    try:
        await operation
        print(f"{label}: ok")
    except OperationError as error:
        print(f"{label}: {error.kind}")


async def main() -> None:
    async with Machine.start(image="alpine") as machine:
        await show("exec past its timeout", machine.exec("sleep 5", timeout=1))
        await show("read a missing file", machine.files.read("/missing"))
        await show("write without a parent directory", machine.files.write("/no/such/file", b"x"))

        long = await machine.exec("echo 0123456789", max_output_bytes=4)
        print("truncated:", long.stdout_truncated, long.stdout.decode())

        # Cancellation: cancelling the task cancels the call on the host.
        try:
            async with asyncio.timeout(1):
                await machine.exec("sleep 60")
        except TimeoutError:
            print("cancelled exec: TimeoutError")

        # The machine is still usable.
        print("after:", (await machine.exec("true")).exit_code)


asyncio.run(main())
