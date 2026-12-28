import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Machine } from 'nestlet';

async function sh(machine: Machine, command: string): Promise<string> {
  const result = await machine.exec(command);
  assert.equal(result.exitCode, 0, new TextDecoder().decode(result.stderr));
  return new TextDecoder().decode(result.stdout);
}

// Prepare once. Do the slow setup here: packages, migrations, fixtures.
let base: Machine;
before(async () => {
  base = await Machine.start({ image: 'alpine' });
  await sh(base, 'mkdir /app && printf "alice\\n" > /app/users.txt');
});
after(() => base?.destroy());

// Every test gets its own copy of the prepared disk.
test('adding a user', async () => {
  await using machine = await base.fork();
  await sh(machine, 'echo bob >> /app/users.txt');
  assert.equal(await sh(machine, 'cat /app/users.txt'), 'alice\nbob\n');
});

test('deleting every user', async () => {
  await using machine = await base.fork();
  await sh(machine, ': > /app/users.txt');
  assert.equal(await sh(machine, 'cat /app/users.txt'), '');
});

test('the prepared machine is untouched', async () => {
  assert.equal(await sh(base, 'cat /app/users.txt'), 'alice\n');
});
