import { atOnce } from 'tinfra';
import type { AtOnceScenario } from 'tinfra';

interface Team {
  readonly members: string[];
}

const leave = (name: string) => (id: string, team: Team) =>
  fetch(`http://localhost/${id}/${team.members.indexOf(name)}`, { method: 'DELETE' });
const scenario: AtOnceScenario<Team> = {
  given: (id) => ({ members: [id] }),
  run: { 'ana leaves': leave('ana'), 'leo leaves': leave('leo') },
  read: (_id, team) => team.members,
  tries: 10,
};

export const check = (signal: AbortSignal): Promise<void> => atOnce({ ...scenario, signal });

// What `given` returns types `data`, and without it there is none.
export const inferred = (): Promise<void> =>
  atOnce({
    given: () => ({ total: 1 }),
    run: { add: (_id, data) => data.total + 1, remove: (_id, data) => data.total - 1 },
    read: (_id, data) => data.total,
  });
export const bare = (): Promise<void> =>
  atOnce({ run: { add: (id) => id, remove: (id) => id }, read: (id) => id });
