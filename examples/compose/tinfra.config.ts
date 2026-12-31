import { tinfra } from 'tinfra';
import { compose } from 'tinfra/resources';
import type { Infra } from './generated/stack/infra';
const t = tinfra.include(compose<Infra>('./compose.yaml', { name: 'stack' }));

export default t;
