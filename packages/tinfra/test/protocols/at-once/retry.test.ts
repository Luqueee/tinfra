import { describe, expect, it } from 'vitest';
import { atOnce } from '../../../src/protocols/at-once';
import { counted, failure, pause, total } from './apps';

describe.concurrent('atOnce, when one operation is refused', () => {
  it('lets the loser of a conflict try again', async () => {
    const { count, scenario } = counted(total({ status: 409, applies: false }));
    await atOnce({ ...scenario, tries: 3 });
    expect(count.started).toBeGreaterThan(2 * (4 + 3));
  });

  it('lets the loser try again when `read` throws without its change', async () => {
    const scenario = {
      ...total({ status: 409, applies: false }),
      read: (_: string, { value }: { value: number }) => {
        if (value !== 11) throw new Error('not found');
        return value;
      },
    };
    await expect(atOnce({ ...scenario, tries: 3 })).resolves.toBeUndefined();
  });

  it('passes a crash that did no damage, when the scenario allows crashes', async () => {
    await expect(
      atOnce({ ...total({ status: 500, applies: false }), tries: 3, allowCrashes: true }),
    ).resolves.toBeUndefined();
  });

  it('fails when the crash had applied its change and the retry repeats it', async () => {
    const error = await failure(atOnce(total({ status: 500, applies: true })));
    expect(error.code).toBe('neither_order');
    expect(error.message).toMatch(/add (one|ten): got 500/);
    expect(error.message).toMatch(/add (one|ten), sent again: got 200/);
    expect(error.message).toMatch(/value: expected 11, got (12|21)/);
  });

  it('fails when the crash had applied its change and the retry is refused', async () => {
    let inFlight = 0;
    const join = async (members: Set<string>, name: string) => {
      if (members.has(name)) return new Response(null, { status: 409 });
      const crowded = inFlight++ > 0;
      await pause();
      inFlight--;
      members.add(name);
      return new Response(null, { status: crowded ? 500 : 200 });
    };
    const error = await failure(
      atOnce({
        given: () => new Set<string>(),
        run: {
          'ana joins': (_, members) => join(members, 'ana'),
          'leo joins': (_, members) => join(members, 'leo'),
        },
        read: (_, members) => [...members].toSorted(),
      }),
    );
    expect(error.message).toContain('sent again: got 409');
    expect(error.message).toContain('only what was accepted differs');
    expect(error.message).toContain("`read` returned [ 'ana', 'leo' ]");
  });
});
