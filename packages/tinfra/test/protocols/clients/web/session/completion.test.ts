import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { editor, repositoryOptions } from '../../../../project/fixtures/editor';

const use = `import type { WebClient } from '../../../../../src/protocols/clients/web';

declare const client: WebClient<unknown, {
  home: { elements: {} };
  user: { route: { parameters: ['id'] }; elements: {} };
}>;
const home = await client.open('home');
await home.goto('/*goto*/');
await home.at('/*at*/');
await client.open('/*open*/');
`;

it('completes page names where a page is opened or visited', { timeout: 60_000 }, () => {
  const ide = editor(dirname(fileURLToPath(import.meta.url)), use, repositoryOptions());
  expect(ide.offered('open')).toEqual(['home', 'user']);
  expect(ide.offered('goto')).toEqual(['home', 'user']);
  expect(ide.offered('at')).toEqual(['home', 'user']);
});
