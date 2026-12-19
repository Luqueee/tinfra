import path from 'node:path';
import { readJson } from './files';
import type { Diagnostic, ExceptionRecord, ModuleRecord, Policy, Registry } from './model';
import { exactKeys, object, stringArray, validPackage, validProfiles, validTooling } from './shape';

const policyPath = 'tooling/policies/policy.json';
const registryPath = 'tooling/policies/registry.json';
const exceptionsPath = 'tooling/policies/exceptions.json';
const productionKeys = [
  'maxFilesPerDirectory',
  'maxSubdirectories',
  'maxEntriesPerDirectory',
  'maxFeatureDepth',
  'maxFileLines',
  'maxFunctionLines',
  'maxComplexity',
  'maxNesting',
  'maxParameters',
];
const testKeys = [
  'maxFilesPerDirectory',
  'maxSubdirectories',
  'maxEntriesPerDirectory',
  'maxFeatureDepth',
];
const topPolicyKeys = [
  'version',
  'production',
  'tests',
  'dependencies',
  'barrels',
  'profiles',
  'exceptions',
];

function moduleProperties(value: Record<string, unknown>): boolean {
  return (
    Object.keys(value).every((key) =>
      [
        'id',
        'package',
        'path',
        'entryPoints',
        'allowedModules',
        'pure',
        'effectExecution',
        'family',
      ].includes(key),
    ) &&
    typeof value.id === 'string' &&
    typeof value.package === 'string' &&
    typeof value.path === 'string' &&
    stringArray(value.entryPoints) &&
    stringArray(value.allowedModules)
  );
}

const optionalFamily = (family: unknown) =>
  family === undefined || family === 'relational' || family === 'keyvalue' || family === 'document';

function isModule(value: unknown): value is ModuleRecord {
  return (
    object(value) &&
    moduleProperties(value) &&
    (value.pure === undefined || typeof value.pure === 'boolean') &&
    (value.effectExecution === undefined || typeof value.effectExecution === 'boolean') &&
    optionalFamily(value.family) &&
    !(value.pure && value.effectExecution)
  );
}

function isException(value: unknown): value is ExceptionRecord {
  return (
    object(value) &&
    exactKeys(value, ['ruleId', 'path', 'reason', 'owner', 'issue', 'expires']) &&
    ['ruleId', 'path', 'reason', 'owner', 'issue', 'expires'].every((key) => {
      const field = value[key];
      return typeof field === 'string' && field.trim().length > 0;
    })
  );
}

function validProduction(value: unknown): boolean {
  return (
    object(value) &&
    exactKeys(value, productionKeys) &&
    productionKeys.every((key) => Number.isInteger(value[key]) && Number(value[key]) >= 0)
  );
}
function validTests(value: unknown): boolean {
  return (
    object(value) &&
    exactKeys(value, testKeys) &&
    testKeys.every((key) => Number.isInteger(value[key]) && Number(value[key]) >= 0)
  );
}
function validDependencies(value: unknown): boolean {
  return (
    object(value) &&
    exactKeys(value, ['defaultPolicy', 'allowCycles', 'allowNonLiteralDynamicImports']) &&
    value.defaultPolicy === 'deny' &&
    value.allowCycles === false &&
    value.allowNonLiteralDynamicImports === false
  );
}
function validBarrels(value: unknown): boolean {
  return (
    object(value) &&
    exactKeys(value, ['allowWildcard', 'allowExecutableStatements', 'allowDefaultExport']) &&
    value.allowWildcard === false &&
    value.allowExecutableStatements === false &&
    value.allowDefaultExport === false
  );
}

function validatePolicy(value: unknown): value is Policy {
  return (
    object(value) &&
    exactKeys(value, topPolicyKeys) &&
    value.version === 1 &&
    typeof value.exceptions === 'string' &&
    validProduction(value.production) &&
    validTests(value.tests) &&
    validDependencies(value.dependencies) &&
    validBarrels(value.barrels) &&
    validProfiles(value.profiles)
  );
}

function registryProperties(value: Record<string, unknown>): boolean {
  return (
    Object.keys(value).every((key) =>
      [
        'version',
        'packages',
        'modules',
        'externalDependencies',
        'toolingRoots',
        'toolingProfiles',
      ].includes(key),
    ) &&
    value.version === 1 &&
    stringArray(value.externalDependencies) &&
    validTooling(value)
  );
}

function validateRegistry(value: unknown): value is Registry {
  return (
    object(value) &&
    registryProperties(value) &&
    Array.isArray(value.packages) &&
    Array.isArray(value.modules) &&
    value.packages.every(validPackage) &&
    value.modules.every(isModule)
  );
}

function exceptionProblem(exception: ExceptionRecord, root: string): string | undefined {
  const date = new Date(`${exception.expires}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(exception.expires) ||
    Number.isNaN(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== exception.expires
  )
    return `Invalid exception expiry ${exception.expires}.`;
  if (exception.expires < new Date().toISOString().slice(0, 10))
    return `Expired exception ${exception.ruleId} for ${exception.path}.`;
  if (
    exception.path.includes('*') ||
    path.isAbsolute(exception.path) ||
    exception.path.split(/[\\/]/).includes('..')
  )
    return `Exception path must be exact and repository-relative: ${exception.path}.`;
  if (!path.resolve(root, exception.path).startsWith(`${path.resolve(root)}${path.sep}`))
    return `Exception escapes repository: ${exception.path}.`;
  return undefined;
}
function exceptionDiagnostics(exceptions: unknown, root: string): Diagnostic[] {
  if (!Array.isArray(exceptions) || !exceptions.every(isException))
    return [
      {
        ruleId: 'POLICY-001',
        path: exceptionsPath,
        message: 'Exceptions must be an array of complete, exact-scope records.',
      },
    ];
  return exceptions.flatMap((exception) => {
    const message = exceptionProblem(exception, root);
    return message ? [{ ruleId: 'POLICY-001', path: exceptionsPath, message }] : [];
  });
}

function policyFailure(pathName: string, message: string): { diagnostics: Diagnostic[] } {
  return { diagnostics: [{ ruleId: 'POLICY-001', path: pathName, message }] };
}

export async function loadPolicies(root: string): Promise<{
  policy?: Policy;
  registry?: Registry;
  exceptions?: ExceptionRecord[];
  diagnostics: Diagnostic[];
}> {
  try {
    const rawPolicy = await readJson(path.join(root, policyPath));
    const rawRegistry = await readJson(path.join(root, registryPath));
    if (!validatePolicy(rawPolicy))
      return policyFailure(policyPath, 'Policy does not match the strict version 1 schema.');
    if (!validateRegistry(rawRegistry))
      return policyFailure(registryPath, 'Registry does not match the strict version 1 schema.');
    const exceptionsFile = path.resolve(root, 'tooling/policies', rawPolicy.exceptions);
    if (!exceptionsFile.startsWith(`${path.resolve(root, 'tooling/policies')}${path.sep}`))
      return policyFailure(policyPath, 'Exception registry must remain inside tooling/policies.');
    const exceptions = await readJson(exceptionsFile);
    const diagnostics = exceptionDiagnostics(exceptions, root);
    if (!Array.isArray(exceptions) || !exceptions.every(isException)) return { diagnostics };
    return { policy: rawPolicy, registry: rawRegistry, exceptions, diagnostics };
  } catch (cause) {
    return policyFailure('tooling/policies', `Cannot load canonical inputs: ${String(cause)}`);
  }
}
