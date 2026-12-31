import type { Manifest, Problem } from '../manifest';
import { bindingProblems } from './bindings';
import { graphProblems } from './graph';
import { nameProblems } from './naming';

/** The one format that is read, or what to change in a manifest written for another one. */
export function versionProblem(manifest: Manifest): Problem | undefined {
  // Data handed in by an agent or from JavaScript can carry any version.
  const version: unknown = manifest.version;
  if (version === 2) return undefined;
  return {
    code: 'unsupported-version',
    message:
      typeof version === 'number'
        ? `Manifest version ${version} is not supported`
        : 'The manifest has no numeric version',
    hint: 'Set version: 2 (plan() does) and migrate: a service port, or {port} in its env, becomes listen: { env, port }; a container port becomes endpoints: { name: { protocol, port } }, and ref() takes an endpoint or expose name instead of host, port or address; a database image becomes container: { image }',
  };
}

/**
 * Checks a manifest before anything is rendered or started, and reports every problem at once:
 * unsafe or repeated names, references to bindings or outputs that do not exist, cycles, a
 * session-wide binding that uses a database isolated per test, unsupported database engines,
 * absolute paths and paths that leave the project, and unknown or malformed fields. A manifest of
 * another version is reported as that alone: nothing else in it is read.
 *
 * @param manifest - The manifest to check.
 * @returns The problems, each with a code, what is wrong and what to change; empty when valid.
 */
export function validate(manifest: Manifest): readonly Problem[] {
  const version = versionProblem(manifest);
  if (version) return [version];
  if (manifest.bindings.length === 0)
    return [
      {
        code: 'empty-manifest',
        message: 'The manifest has no bindings',
        hint: 'Add at least one service, container or database',
      },
    ];
  return [
    ...nameProblems(manifest),
    ...manifest.bindings.flatMap(bindingProblems),
    ...graphProblems(manifest),
  ];
}
