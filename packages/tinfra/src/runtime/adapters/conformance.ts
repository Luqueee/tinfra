// The suites that prove an adapter keeps the contract of its port.
export {
  runComponentConformance as component,
  runComponentSourceConformance as componentSource,
} from '../../infrastructure/components';
export { runComponentResourceConformance as componentResource } from '../../infrastructure/service-resources';
export { runWebDriverConformance as web } from '../../protocols/clients/web';
export {
  runDocumentDriverConformance as document,
  runKeyValueDriverConformance as keyValue,
  runRelationalDriverConformance as relational,
} from '../databases';
export { runContainerConformance as container } from '../resources/containers';
export { runRunnerConformance as runner } from '../environment';
export { runSourceAdapterConformance as source } from './source-suite';
