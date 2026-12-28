import asyncio

from nestlet import Machine, Network

URL = "https://github.com"
PROBE = f'wget -q -T 10 -O /dev/null {URL} && echo "reached {URL}" || echo "no network"'


async def main() -> None:
    # A machine has no network unless you ask for one.
    async with Machine.start(image="alpine") as offline:
        print((await offline.exec(PROBE)).stdout.decode(), end="")

    async with Machine.start(image="alpine", network=Network.nat()) as online:
        print((await online.exec(PROBE)).stdout.decode(), end="")


asyncio.run(main())
