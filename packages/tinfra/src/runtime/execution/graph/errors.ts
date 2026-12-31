import { tagError, TinfraError } from '../../errors';

/** The resources of an environment reference each other in a loop; `message` shows the loop. */
export class CycleError extends TinfraError {
  static {
    tagError(this, 'CycleError');
  }

  declare readonly code: 'dependency_cycle';

  constructor(path: readonly string[]) {
    super('dependency_cycle', `Resource dependency cycle: ${path.join(' -> ')}`);
    this.name = 'CycleError';
  }
}
