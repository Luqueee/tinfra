export type ActorState =
  | 'created'
  | 'running'
  | 'waiting'
  | 'executing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export const transitions: Readonly<Record<ActorState, readonly ActorState[]>> = {
  created: ['running'],
  running: ['waiting', 'completed', 'failed', 'cancelled'],
  waiting: ['executing', 'cancelled'],
  executing: ['running', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

export function transition(from: ActorState, to: ActorState): ActorState {
  if (!transitions[from].includes(to)) throw new Error(`An actor cannot go from ${from} to ${to}`);
  return to;
}

export function isFinished(state: ActorState): boolean {
  return transitions[state].length === 0;
}
