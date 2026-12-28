import assert from 'node:assert/strict';
import {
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
  KitError,
  addProject,
  createDemo,
  checkProjects,
  cleanProjects,
  composeInfra,
  discoverWeb,
  doctorProjects,
  generateProjects,
  inspect,
  introspectProject,
  projectPlan as plan,
  projectRef as ref,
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
