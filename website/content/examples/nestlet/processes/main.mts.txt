import { Machine } from 'nestlet';

const text = new TextDecoder();
await using machine = await Machine.start({ image: 'alpine' });

// exec waits for the command and returns its output. A nonzero exit is a result, not an error.
const failed = await machine.exec(['ls', '/missing']);
console.log('exit code:', failed.exitCode);
process.stdout.write(text.decode(failed.stderr));

// spawn streams output while the process runs.
await using counter = await machine.spawn(['sh', '-c', 'for i in 1 2 3; do echo "line $i"; sleep 0.2; done']);
for await (const chunk of counter.stdout) process.stdout.write(chunk);
console.log('counter:', (await counter.exited).code);

// Standard input.
await using upper = await machine.spawn(['tr', 'a-z', 'A-Z'], { stdin: true });
await upper.stdin!.write('typed on the host\n');
await upper.stdin!.end();
for await (const chunk of upper.stdout) process.stdout.write(chunk);

// A pseudo-terminal, with its size.
await using terminal = await machine.spawn(['stty', 'size'], { terminal: { rows: 30, cols: 100 } });
for await (const chunk of terminal.stdout) process.stdout.write(chunk);
