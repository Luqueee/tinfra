// Answers every request with the database URL it was given, so an example can show the service sees it.
import { createServer } from 'node:http';

const server = createServer((req, res) => {
  res.end(req.url === '/health' ? 'ok' : (process.env.DATABASE_URL ?? ''));
});

server.listen(0, '127.0.0.1', () => {
  const address = server.address();
  if (address !== null && typeof address === 'object')
    console.log(`TINFRA_READY http://127.0.0.1:${address.port}`);
});
