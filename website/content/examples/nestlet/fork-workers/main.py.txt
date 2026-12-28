import asyncio

from nestlet import Machine


async def sh(machine: Machine, command: str) -> str:
    result = await machine.exec(command)
    if result.exit_code != 0:
        raise RuntimeError(f"{command}: {result.stderr.decode()}")
    return result.stdout.decode()


async def use(worker: Machine) -> str:
    await sh(worker, f'echo "written by {worker.name}" > /work/own.txt')
    return await sh(worker, "cat /work/base.txt /work/own.txt")


async def main() -> None:
    async with Machine.start(image="alpine") as base:
        await sh(base, 'mkdir /work && echo "prepared once" > /work/base.txt')

        # An installed host runs 4 machines at once by default: the base and 3 forks.
        workers: list[Machine] = []
        try:
            for name in ("worker-1", "worker-2", "worker-3"):
                workers.append(await base.fork(name=name))
            reports = await asyncio.gather(*(use(worker) for worker in workers))
            print("".join(reports))
            print("base:", await sh(base, "ls /work"), end="")
        finally:
            await asyncio.gather(*(worker.destroy() for worker in workers))


asyncio.run(main())
