import { mkdir, writeFile } from 'node:fs/promises';
import { toMilliseconds } from './src/durations.js';

await mkdir('dist', { recursive: true });
await writeFile('dist/durations.json', `${JSON.stringify(toMilliseconds(['5s', '2h', '1d']))}\n`);
