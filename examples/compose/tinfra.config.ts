import { compose, tinfra } from 'tinfra';

// The explicit name keeps the generated type at .tinfra/stack/infra.ts; tinfra generate writes it.
const t = tinfra.use(compose('./compose.yaml', { name: 'stack' }));

export default t;
