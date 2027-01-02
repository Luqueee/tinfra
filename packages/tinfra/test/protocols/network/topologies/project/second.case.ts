import { vitest } from 'tinfra/vitest';
import { recovers } from './scenario';
import t from './tinfra.config';

t.test(vitest)('recovers its lost reply', async ({ checkout, billing, db, net, sql }) =>
  recovers({ checkout, billing, db, net, sql }, 'second'),
);
