import asyncio
import unittest

from nestlet import Machine

# One event loop for the whole module, so the tests can share the prepared machine.
runner = asyncio.Runner()
base: Machine


async def sh(machine: Machine, command: str) -> str:
    result = await machine.exec(command)
    if result.exit_code != 0:
        raise AssertionError(result.stderr.decode())
    return result.stdout.decode()


async def prepare() -> Machine:
    # Prepare once. Do the slow setup here: packages, migrations, fixtures.
    machine = await Machine.start(image="alpine")
    try:
        await sh(machine, 'mkdir /app && printf "alice\\n" > /app/users.txt')
    except BaseException:
        await machine.destroy()
        raise
    return machine


def setUpModule() -> None:
    global base
    base = runner.run(prepare())


def tearDownModule() -> None:
    try:
        runner.run(base.destroy())
    finally:
        runner.close()


class UsersTest(unittest.TestCase):
    # Every test gets its own copy of the prepared disk.
    def run_in_fork(self, command: str) -> str:
        async def scenario() -> str:
            async with base.fork() as machine:
                await sh(machine, command)
                return await sh(machine, "cat /app/users.txt")

        return runner.run(scenario())

    def test_adding_a_user(self) -> None:
        self.assertEqual(self.run_in_fork("echo bob >> /app/users.txt"), "alice\nbob\n")

    def test_deleting_every_user(self) -> None:
        self.assertEqual(self.run_in_fork(": > /app/users.txt"), "")

    def test_the_prepared_machine_is_untouched(self) -> None:
        self.assertEqual(runner.run(sh(base, "cat /app/users.txt")), "alice\n")


if __name__ == "__main__":
    unittest.main(verbosity=2)
