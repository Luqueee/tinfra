/** The name each fixture config binds its service under; the contract is written to `.tinfra/contracts/`. */
export const bindings: Readonly<Record<string, string>> = {
  externalExpress: 'mantis',
  externalFastify: 'benchmark',
  externalFiber: 'forms',
  externalGin: 'basic',
};
