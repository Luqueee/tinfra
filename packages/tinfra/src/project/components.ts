// Builds, packs and publishes components; `load` and `project` read those of a project.
export { build, lock, pack, verify } from '../infrastructure/components';
export { loadComponents as load, projectComponents as project } from './operations';
