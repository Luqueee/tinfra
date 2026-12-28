import asyncio

import nestlet


async def main() -> None:
    async with nestlet.connect() as client:
        image = await client.images.pull("hello-world")
        print("pulled", ", ".join(image.tags))

        # Booting a machine does not run the image's ENTRYPOINT or CMD. spawn with image_default does.
        async with client.machines.start(image="hello-world") as machine:
            async with machine.spawn([], image_default=True) as command:
                output = (await command.stdout.read()).decode()
                print(next(line for line in output.splitlines() if line.startswith("Hello")))
                print("exit code:", (await command.wait()).exit_code)


asyncio.run(main())
