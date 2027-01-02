import { vitest } from 'tinfra/vitest';
import { cancels } from './scenario';
import t from './tinfra.config';

t.test(vitest)('is cancelled with its fault armed', async ({ checkout, billing, db, net, sql }) =>
  cancels({ checkout, billing, db, net, sql }),
);
