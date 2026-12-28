import type { Limits } from '../format/paths';
import type { ComponentEvent, ComponentSourceContext } from '../model';

export interface Session {
  readonly cwd: string;
  readonly root: string;
  readonly defaultRoot: boolean;
  readonly signal: AbortSignal;
  /** The one object every source of this operation receives. */
  readonly context: ComponentSourceContext;
  readonly offline: boolean;
  readonly limits: Limits;
  readonly emit: (type: ComponentEvent['type'], id: string) => void;
}
