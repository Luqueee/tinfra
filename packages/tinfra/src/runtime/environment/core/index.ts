export {
  acquire,
  managedConnection,
  needsRequired,
  select,
  standaloneFailure,
  throwNews,
} from './hosting';
export type { Attachable, TestFile, TestScope } from './hosting';
export {
  cancelStarting,
  closeFailed,
  serveHost,
  startedOutputs,
  missingFor,
  onDemand,
  openChild,
  openSession,
  planHost,
} from './scopes';
export type { Open } from './scopes';
export {
  check,
  closure,
  declareValue,
  environment,
  fromDefinition,
  include,
  configure,
  hookTimeoutMs,
  inheritOutput,
  invoke,
  isResource,
  keepClient,
  override,
  answerSelection,
  selectedResources,
  sourceBindings,
  sessionState,
  generationCapabilities,
  webBinding,
  withoutIsolation,
  withImporter,
  withPlugin,
} from './state';
export type { State } from './state';
