import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProjectError } from '../../../../src/project/setup/errors';
import { workspace } from '../../../../src/project/setup/render/workspace';

const billing = { name: 'billing', dir: 'services/billing' };
const web = { name: 'web', dir: 'web' };
const file = async () => join(await mkdtemp(join(tmpdir(), 'kit-ws-')), 'tinfra.config.ts');

describe('workspace', () => {
  it('writes a file that includes each project under its name', async () => {
    const path = await file();
    expect(await workspace([billing, web], path)).toMatchObject({
      status: 'created',
      added: ['billing', 'web'],
    });
    expect(await readFile(path, 'utf8')).toBe(
      [
        "import { tinfra } from 'tinfra';",
        "import billing from './services/billing/tinfra.config';",
        "import web from './web/tinfra.config';",
        '',
        'export default tinfra',
        "  .include('billing', billing)",
        "  .include('web', web);",
        '',
      ].join('\n'),
    );
  });

  it('adds a new project to the chain of the file and keeps the rest', async () => {
    const path = await file();
    await workspace([billing], path);
    const edited = `// mine\n${await readFile(path, 'utf8')}`;
    await writeFile(path, edited);
    const result = await workspace([billing, web], path);
    expect(result).toMatchObject({ status: 'updated', added: ['web'], skipped: ['billing'] });
    const text = await readFile(path, 'utf8');
    expect(text).toContain('// mine');
    expect(text).toContain("import web from './web/tinfra.config';");
    expect(text).toContain("  .include('web', web);");
    expect((await workspace([billing, web], path)).status).toBe('unchanged');
  });

  it('prints what to add when the file is not a chain it can extend', async () => {
    const path = await file();
    await writeFile(path, 'export default makeIt();\n');
    const result = await workspace([web], path);
    expect(result.status).toBe('printed');
    expect(result.text).toContain("  .include('web', web)");
    expect(await readFile(path, 'utf8')).toBe('export default makeIt();\n');
  });

  it('refuses names and directories that would break the file', async () => {
    const path = await file();
    for (const bad of [
      { name: 'Bad', dir: 'a' },
      { name: 'a', dir: '../out' },
      { name: 'a', dir: '/abs' },
    ])
      await expect(workspace([bad], path)).rejects.toBeInstanceOf(ProjectError);
    await expect(
      workspace(
        [
          { name: 'a-b', dir: 'x' },
          { name: 'a-b', dir: 'y' },
        ],
        path,
      ),
    ).rejects.toMatchObject({ code: 'invalid_workspace' });
  });

  it('refuses to overwrite a file that changed since it was read', async () => {
    const path = await file();
    await writeFile(path, 'new');
    await expect(workspace([web], path, { read: '' })).rejects.toMatchObject({
      code: 'file_changed',
    });
  });
});
