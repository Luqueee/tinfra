// A service that records what it was started with, then answers with its pid.
import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';

const started = { pid: process.pid, argv: process.argv, env: process.env };
appendFileSync(String(process.argv[2]), `${JSON.stringify(started)}\n`);
const server = createServer((_, response) => response.end(String(process.pid)));
server.listen(0, '127.0.0.1', () =>
  setTimeout(
    () => {
      const address = server.address();
      if (address && typeof address === 'object')
        console.log(`TINFRA_READY http://127.0.0.1:${address.port}`);
    },
    Number(process.env.DELAY_MS ?? 0),
  ),
);
