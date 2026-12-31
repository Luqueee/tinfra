import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runAdd } from '../../src/add';
import { log } from '../../src/report';

const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A workspace with one project folder `billing` holding `files`. */
async function workspace(files: Record<string, string>) {
  const cwd = await mkdtemp(join(tmpdir(), 'tinfra-add-'));
  roots.push(cwd);
  await mkdir(join(cwd, 'billing'));
  for (const [name, text] of Object.entries(files))
    await writeFile(join(cwd, 'billing', name), text);
  return { cwd, path: 'billing', config: join(cwd, 'tinfra.config.ts') };
}

const answers = (...texts: string[]) => {
  const questions: string[] = [];
  return {
    questions,
    ask: async (question: string) => (questions.push(question), texts.shift() ?? ''),
  };
};
const logged = () => {
  const lines: string[] = [];
  for (const level of ['info', 'warn', 'success'] as const)
    vi.spyOn(log, level).mockImplementation(
      Object.assign((message: unknown) => void lines.push(`${level}: ${String(message)}`), {
        raw: () => {},
      }),
    );
  return lines;
};
const docker = (expose: string) => `FROM node:22\nEXPOSE ${expose}\nCMD ["node", "a.js"]\n`;
const pkg = JSON.stringify({ name: 'billing', scripts: { start: 'node server.js' } });

describe('tinfra add on the terminal', () => {
  it('shows the decision, the files and the outcome in order', async () => {
    const lines = logged();
    const project = await workspace({ Dockerfile: docker('8080') });
    await runAdd({ ...project, yes: true });
    expect(lines.map((line) => line.split('\n')[0])).toEqual([
      expect.stringMatching(/^info: billing {2}service/),
      'info:   container: Dockerfile (Dockerfile)',
      'info:   port: 8080',
      'info: Files to write: tinfra.config.ts',
      expect.stringMatching(/^success: Declared "billing" in .*tinfra test --only=billing$/),
    ]);
  });

  it('lists the choices, and takes Enter and yes/no text as before', async () => {
    logged();
    const project = await workspace({ 'package.json': pkg, '.env.example': 'PORT=3000\n' });
    const { ask, questions } = answers('  Yes ', '');
    expect(await runAdd(project, ask)).toMatchObject({ chosen: 'process', wrote: true });
    expect(questions).toEqual([
      'Port\n  Yes — Pick a free port (PORT)\n  No  — Keep app settings\nChoice: [y/N] ',
      'Write these files?\n  Yes — Write files\n  No  — Cancel\nChoice: [Y/n] ',
    ]);
    expect(await readFile(project.config, 'utf8')).toContain("listen: { env: 'PORT' }");
  });

  it('takes text that names no choice as skipping', async () => {
    logged();
    const project = await workspace({
      'Dockerfile.dev': docker('1'),
      'Dockerfile.prod': docker('2'),
    });
    const { ask, questions } = answers('nope');
    expect(await runAdd(project, ask)).toMatchObject({ chosen: 'none', wrote: false });
    expect(questions).toEqual([
      'Which Dockerfile should Tinfra build?\n  [1] Dockerfile.dev\n  [2] Dockerfile.prod\n  [Enter] Do not add this project\nChoice: ',
    ]);
  });

  it('refuses to ask without a terminal', async () => {
    logged();
    const project = await workspace({ Dockerfile: docker('80') });
    const tty = process.stdin.isTTY;
    process.stdin.isTTY = false;
    try {
      await expect(runAdd(project)).rejects.toThrow('run it in a terminal or pass --yes');
    } finally {
      process.stdin.isTTY = tty;
    }
    await expect(readFile(project.config)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
