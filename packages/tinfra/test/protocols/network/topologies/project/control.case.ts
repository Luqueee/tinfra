import { vitest } from 'tinfra/vitest';
import { control } from './scenario';
import t from './tinfra.config';

t.test(vitest)('buys cleanly next to the faults', async ({ checkout, billing, db, net, sql }) =>
  control({ checkout, billing, db, net, sql }),
);
