import asyncio

import nestlet
from nestlet import Machine

JOBS = {"alpine": "alpine:3.22", "debian": "debian:stable-slim", "ubuntu": "ubuntu:24.04"}


async def os_name(image: str) -> str:
    async with Machine.start(image=image) as machine:
        result = await machine.exec('. /etc/os-release && echo "$ID"')
        if result.exit_code != 0:
            raise RuntimeError(result.stderr.decode())
        return result.stdout.decode().strip()


async def main() -> None:
    # A host pulls 2 images at a time, so fetch them before starting machines in parallel.
    async with nestlet.connect() as client:
        for image in JOBS.values():
            await client.images.pull(image)

    # A TaskGroup cancels the other jobs when one fails, and each block still destroys its machine.
    # An installed host runs 4 machines at once by default; use a semaphore when you have more jobs.
    async with asyncio.TaskGroup() as group:
        tasks = {name: group.create_task(os_name(image)) for name, image in JOBS.items()}
    for name, task in tasks.items():
        print(f"{name}: {task.result()}")


asyncio.run(main())
