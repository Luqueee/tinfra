// A host in its own process, so that a test can kill it.
import { serveRun } from '../../../../../src/runtime/execution/runners/exchange';
import { growingHost } from '../../../../../src/runtime/environment/core/scopes';
import { fixture } from './project';

const { state } = fixture(process.cwd());
const served = await serveRun(growingHost(state, undefined));
process.stdout.write(`${served.connection}\n`);
