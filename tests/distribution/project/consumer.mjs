import assert from 'node:assert/strict';
import { componentSources, defineComponent } from 'tinfra/adapters';
import {
  ComponentError,
  ProjectError,
  addProject,
  cache,
  createDemo,
  checkProjects,
  cleanProjects,
  components,
  composeInfra,
  discoverWeb,
  doctorProjects,
  generateProjects,
  inspect,
  introspectProject,
  manifest,
  testProjects,
  validate,
  workspace,
  write,
} from 'tinfra/project';
import {
  ComponentError as KitComponentError,
  components as KitComponents,
  cache as KitCache,
  addProject as kitAddProject,
  checkProjects as kitCheckProjects,
  cleanProjects as kitCleanProjects,
  composeInfra as kitComposeInfra,
  createDemo as kitCreateDemo,
  discoverWeb as kitDiscoverWeb,
  doctorProjects as kitDoctorProjects,
  generateProjects as kitGenerateProjects,
  introspectProject as kitIntrospectProject,
  testProjects as kitTestProjects,
} from '@tinfra/kit';
import * as kit from '@tinfra/kit';

for (const [facade, direct] of [
  [kitAddProject, addProject],
  [kitCheckProjects, checkProjects],
  [kitCleanProjects, cleanProjects],
  [kitComposeInfra, composeInfra],
  [kitCreateDemo, createDemo],
  [kitDiscoverWeb, discoverWeb],
  [kitDoctorProjects, doctorProjects],
  [kitGenerateProjects, generateProjects],
  [kitIntrospectProject, introspectProject],
  [kitTestProjects, testProjects],
  [KitComponentError, ComponentError],
]) {
  assert.equal(typeof direct, 'function');
  assert.equal(facade, direct);
}
assert.deepEqual(
  { ProjectError, inspect, manifest, validate, workspace, write },
  {
    ProjectError: kit.ProjectError,
    inspect: kit.inspect,
    manifest: kit.manifest,
    validate: kit.validate,
    workspace: kit.workspace,
    write: kit.write,
  },
);
assert.equal(KitComponents, components);
assert.equal(KitCache, cache);
await assert.rejects(
  components.build({
    components: [
      defineComponent({
        id: 'unlocked',
        source: componentSources.local(),
        manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE'] },
      }),
    ],
  }),
  (error) => error instanceof ComponentError && error.code === 'lock-missing',
);
