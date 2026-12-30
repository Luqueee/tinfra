import assert from 'node:assert/strict';
import { template } from 'tinfra';
import { job, logs, mongo, port, serviceWith } from 'tinfra/resources';
import { GrpcStatusError } from 'tinfra/protocols';
import { mergeContracts } from 'tinfra/codegen';
import { drivers, conformance } from 'tinfra/adapters';

for (const value of [
  GrpcStatusError,
  drivers.documentClient,
  drivers.documentSource,
  job,
  logs,
  mergeContracts,
  mongo,
  drivers.mongo,
  port,
  conformance.document,
  serviceWith,
  template,
])
  assert.ok(value);
