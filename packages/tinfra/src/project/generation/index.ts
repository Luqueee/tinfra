export { projects, safeProjectOutputs, validateOutputDirectory } from '../config';
export { prepareBinding, planBinding, planAutomaticWeb } from './prepare';
export {
  assertDistinctAutomaticWeb,
  discoverWeb,
  isPathlessWeb,
  observeConfiguredWeb,
  resolveWebModel,
} from '../observation';
export type { ResolvedWebModel } from '../observation';
export { planResourceGenerators } from './prepare';
export { orderGenerators, sourcePlan, validateDestinations } from './artifact-output';
export type { BindingPlan, GeneratorSelection, PlannedGenerator } from './artifact-output';
export type { AdapterRegistry } from '../config';
export { context } from './adapters';
export { checkProjects, checkSources, generateProjects, generateSources } from './generate';
export { composeInfra } from './compose-adapter';
