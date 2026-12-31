/** A process that holds a component resource until it is killed; run with the fixture's project. */
import { tinfra } from '../../../src/runtime/environment';
import { declared, resource } from './fixture';

const [cwd = ''] = process.argv.slice(2);
const app = tinfra.bind('engine', resource(declared(), { cwd }));
const scope = await app.start({ needs: ['engine'] });
process.stdout.write(`${scope.values.engine.url}\n`);
// Keeps the component busy in a loop that never lets it see a signal.
await fetch(`${scope.values.engine.url}/busy`);
