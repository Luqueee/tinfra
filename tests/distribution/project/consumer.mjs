import assert from 'node:assert/strict';
import {
  ComponentError as KitComponentError,
  components as KitComponents,
  defineComponent as KitDefineComponent,
  loadComponents as KitLoadComponents,
  localFiles as KitLocalFiles,
  runComponentConformance as KitRunComponentConformance,
  runComponentSourceConformance as KitRunComponentSourceConformance,
  cache as KitCache,
  httpArtifacts as KitHttpArtifacts,
  jsdelivr as KitJsdelivr,
  npmRegistry as KitNpmRegistry,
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
import {
  ComponentError,
  KitError,
  addProject,
  cache,
  createDemo,
  checkProjects,
  cleanProjects,
  components,
  composeInfra,
  defineComponent,
  discoverWeb,
  doctorProjects,
  generateProjects,
  httpArtifacts,
  inspect,
  introspectProject,
  jsdelivr,
  loadComponents,
  localFiles,
  npmRegistry,
  projectPlan as plan,
  projectRef as ref,
  runComponentConformance,
  runComponentSourceConformance,
  secret,
  testProjects,
  validate,
  workspace,
  write,
} from 'tinfra';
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
  [KitDefineComponent, defineComponent],
  [KitLoadComponents, loadComponents],
  [KitLocalFiles, localFiles],
  [KitRunComponentConformance, runComponentConformance],
  [KitRunComponentSourceConformance, runComponentSourceConformance],
  [KitHttpArtifacts, httpArtifacts],
  [KitJsdelivr, jsdelivr],
  [KitNpmRegistry, npmRegistry],
]) {
  assert.equal(typeof direct, 'function');
  assert.equal(facade, direct);
}
assert.deepEqual(
  { KitError, inspect, plan, ref, secret, validate, workspace, write },
  {
    KitError: kit.KitError,
    inspect: kit.inspect,
    plan: kit.plan,
    ref: kit.ref,
    secret: kit.secret,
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
        source: localFiles(),
        manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['NOTICE'] },
      }),
    ],
  }),
  (error) => error instanceof ComponentError && error.code === 'lock-missing',
);
