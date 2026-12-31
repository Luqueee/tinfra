import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withSession } from '../../../../src/runtime/execution';
import { logs, service } from '../../../../src/runtime/resources/processes';

const script = `
console.log('to stdout');
console.error('to stderr');
require('node:http').createServer((_, res) => res.end('ok')).listen(Number(process.env.PORT), '127.0.0.1');
`;

describe('a service that is observed', () => {
  it('reports the port it was given and every output line of both streams', async () => {
    const lines: string[] = [];
    const ports: number[] = [];
    const api = service({
      command: [process.execPath, '-e', script],
      listen: { env: 'PORT' },
      ready: { type: 'http', path: '/', timeoutMs: 5000 },
      observe: { output: (line) => lines.push(line), port: (port) => ports.push(port) },
    });
    await withSession({ api }, async (session) => {
      expect(ports).toEqual([Number(new URL(session.outputs.api?.url ?? '').port)]);
    });
    expect(lines.toSorted()).toEqual(['to stderr', 'to stdout']);
  });

  it('sees the output of a program that dies, which is where the reason is', async () => {
    const lines: string[] = [];
    const api = service({
      command: [process.execPath, '-e', "console.error('missing DATABASE_URL'); process.exit(3)"],
      ready: { type: 'tcp', timeoutMs: 2000 },
      listen: { env: 'PORT' },
      observe: { output: (line) => lines.push(line) },
    });
    const error = await withSession({ api }, async () => {}).catch((cause: unknown) => cause);
    expect(String(error instanceof Error ? error.cause : error)).toContain('code 3');
    expect(lines).toEqual(['missing DATABASE_URL']);
  });
});

const logOf = (outputs: Record<string, string> | undefined) => logs({ log: outputs?.log ?? '' });
const node = (text: string) => [process.execPath, '-e', text];

const talker = service({
  command: node(`
    console.log('booting');
    console.error('warning on stderr');
    setTimeout(() => console.log('ready for work'), 300);
    setInterval(() => {}, 1000);
  `),
  ready: { type: 'started', settleMs: 100 },
});

describe('service logs', () => {
  it('records standard output and error, and waits for a line that was already printed or is still to come', async () => {
    await withSession({ talker }, async ({ outputs }) => {
      const log = logOf(outputs.talker);
      expect(await log.waitFor('warning on stderr')).toBe('warning on stderr');
      expect(await log.waitFor(/^ready for/)).toBe('ready for work');
      expect(await log.text()).toBe('booting\nwarning on stderr\nready for work\n');
    });
  });

  it('fails with the end of the log when the line never appears', async () => {
    await withSession({ talker }, async ({ outputs }) => {
      const log = logOf(outputs.talker);
      await expect(log.waitFor('never printed', { timeoutMs: 200 })).rejects.toThrow(
        /No line matching never printed within 200 ms\. End of the log:\nbooting/,
      );
    });
  });

  it('keeps the observer working and removes the log with the resource', async () => {
    const seen: string[] = [];
    const observed = service({
      command: node("console.log('hello'); setInterval(() => {}, 1000)"),
      ready: { type: 'started', settleMs: 200 },
      observe: { output: (line) => seen.push(line) },
    });
    let path = '';
    await withSession({ observed }, async ({ outputs }) => {
      path = outputs.observed?.log ?? '';
      expect(existsSync(path)).toBe(true);
    });
    expect(seen).toEqual(['hello']);
    expect(existsSync(path)).toBe(false);
  });
});
