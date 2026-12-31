import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { compose } from '../../../../../src/project/generation/compose-adapter';
import { tinfra } from '../../../../../src/runtime/environment';

type Endpoint = Readonly<Record<'host' | 'port', string>>;

const docker = (...args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 30_000 }).trim();

/** An HTTP service that answers `text`. The shell leaves on TERM, so stopping it takes no grace. */
const page = (text: string, mark: string) => ({
  image: 'busybox:1.36',
  command: [
    'sh',
    '-c',
    `trap 'exit 0' TERM; mkdir /www; echo ${text} > /www/index.html; httpd -f -p 8080 -h /www & wait`,
  ],
  ports: ['8080'],
  labels: { 'tinfra.test': mark },
  healthcheck: {
    test: ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:8080/'],
    interval: '250ms',
    retries: 40,
  },
});

async function read({ host, port }: Endpoint): Promise<string> {
  const response = await fetch(`http://${host}:${port}`, { signal: AbortSignal.timeout(5000) });
  expect(response.status).toBe(200);
  return (await response.text()).trim();
}

/** The Compose project of every container, running or not, that carries `mark`. */
const projectsOf = (mark: string) =>
  docker(
    'ps',
    '-a',
    '--filter',
    `label=tinfra.test=${mark}`,
    '--format',
    '{{.Label "com.docker.compose.project"}}',
  )
    .split('\n')
    .filter(Boolean);

it('keeps services acquired in later steps in one stack and removes only that stack', async () => {
  const mark = randomUUID();
  const other = tinfra.use(
    compose<{ neighbour: Endpoint }>({
      services: { neighbour: page('neighbour', `${mark}-other`) },
    }),
  );
  const project = tinfra.use(
    compose<{ uno: Endpoint; dos: Endpoint }>({
      services: { uno: page('uno', mark), dos: page('dos', mark) },
    }),
  );
  await other.run({ needs: ['neighbour'] }, async (neighbours) => {
    const stack = await project.run({ needs: [] }, async ({ use }) => {
      const uno = await use('uno');
      expect(await read(uno)).toBe('uno');
      const dos = await use('dos');
      expect([await read(uno), await read(dos)]).toEqual(['uno', 'dos']);
      const projects = projectsOf(mark);
      const [name = ''] = projects;
      // One container per service, both in one Compose project.
      expect(projects).toEqual([name, name]);
      return name;
    });
    expect(projectsOf(mark)).toEqual([]);
    expect(
      docker('network', 'ls', '-q', '--filter', `label=com.docker.compose.project=${stack}`),
    ).toBe('');
    expect(await read(await neighbours.use('neighbour'))).toBe('neighbour');
  });
  expect(projectsOf(`${mark}-other`)).toEqual([]);
}, 120_000);
