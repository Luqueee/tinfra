// What a driver that declares `page.exchanges` must keep. A driver without it passes unchanged.
import { Effect } from 'effect';
import type {
  ExchangeCapture,
  ExchangeEnd,
  ExchangeListener,
  ExchangeRequest,
} from '../observation';
import { attempt, run } from './effect';
import { withBrowser, withContext } from './lifecycle-checks';
import type { WebConformanceCheck, WebConformanceFixture } from './lifecycle-checks';
import type { WebDriver, WebPage } from './model';

const largest = 1 << 20;
// The bodies the fixture contract names.
const expected = { responseBody: 'tinfra response', requestBody: 'tinfra request' } as const;

interface Wanted {
  readonly method: 'GET' | 'POST';
  readonly request?: boolean;
  readonly response?: boolean;
}

/** One fixture page with a capture, and what the check may do to it. */
interface Stage {
  readonly capture: ExchangeCapture;
  /** Clicks the button that makes the page send `method` to `/api/conformance`. */
  readonly send: (method: Wanted['method']) => Promise<void>;
  readonly timeoutMs: number;
  readonly hold: WebConformanceFixture['hold'];
}

interface Probe {
  readonly listener: ExchangeListener;
  readonly ends: ExchangeEnd[];
  readonly errors: Error[];
  readonly seen: { started: number };
  /** Every call the capture made. */
  readonly heard: () => number;
}

/** Records everything a capture tells its listener about the fixture's requests. */
function probe({ method, request = false, response = false }: Wanted): Probe {
  const ends: ExchangeEnd[] = [];
  const errors: Error[] = [];
  const seen = { started: 0 };
  const listener: ExchangeListener = {
    started(candidate: ExchangeRequest) {
      if (candidate.method !== method) return undefined;
      if (new URL(candidate.url).pathname !== '/api/conformance') return undefined;
      seen.started += 1;
      return {
        request,
        response,
        complete: (end) => void ends.push(end),
        fail: (error) => void errors.push(error),
      };
    },
    lost: (error) => void errors.push(error),
  };
  const heard = () => seen.started + ends.length + errors.length;
  return { listener, ends, errors, seen, heard };
}

async function until(done: () => boolean, timeoutMs: number, rule: string): Promise<void> {
  await run(
    Effect.gen(function* () {
      while (!done()) yield* Effect.sleep(20);
    }).pipe(
      Effect.timeoutOrElse({
        duration: timeoutMs,
        orElse: () => Effect.fail(new Error(rule)),
      }),
    ),
  );
}

/** Arms for the time of `use`; disposed however it ends. */
async function whileArmed(
  stage: Stage,
  listener: ExchangeListener,
  maxBodyBytes: number,
  use: () => Promise<void>,
): Promise<void> {
  const armed = await stage.capture.arm(listener, {
    maxBodyBytes,
    slots: 1,
    maxPendingEvents: 1024,
    bufferBytes: largest * 4,
  });
  try {
    await use();
  } finally {
    await armed[Symbol.asyncDispose]();
  }
}

/** Arms, sends once and reports what the capture heard until the exchange ended. */
async function observe(stage: Stage, wanted: Wanted, maxBytes = largest): Promise<Probe> {
  const found = probe(wanted);
  await whileArmed(stage, found.listener, maxBytes, async () => {
    await stage.send(wanted.method);
    await until(
      () => found.ends.length + found.errors.length > 0,
      stage.timeoutMs,
      'a capture must end the exchange it claimed',
    );
    // A second report of the same request would arrive right behind the first.
    await run(Effect.sleep(100));
  });
  return found;
}

function expectOne(found: Probe, rule: string): ExchangeEnd {
  const [end] = found.ends;
  if (!end || found.seen.started !== 1 || found.ends.length !== 1 || found.errors.length)
    throw new Error(rule, { cause: found.errors[0] });
  return end;
}

async function reportsOnce(stage: Stage): Promise<void> {
  const rule = 'a capture must report one exchange, from its start, with status and provenance';
  const end = expectOne(await observe(stage, { method: 'GET' }), rule);
  // Only a browser that cannot bound bodies may leave the origin of a response unproven.
  const proven =
    end.source === 'network' || (!stage.capture.bodies.response && end.source === 'unknown');
  if (end.status !== 200 || !proven) throw new Error(rule);
  if (end.requestBody || end.responseBody)
    throw new Error('a capture must not collect a body it was not asked for');
}

const directions = [
  { direction: 'response', wanted: { method: 'GET', response: true }, field: 'responseBody' },
  { direction: 'request', wanted: { method: 'POST', request: true }, field: 'requestBody' },
] as const;

/** The declared direction gives exactly the fixture's bytes, and nothing of the other. */
async function wholeBody(stage: Stage, { wanted, field }: (typeof directions)[number]) {
  const rule = `a capture that declares ${field} must give it whole, and only it`;
  const end = expectOne(await observe(stage, wanted), rule);
  const other = field === 'requestBody' ? end.responseBody : end.requestBody;
  if (new TextDecoder().decode(end[field]) !== expected[field] || other) throw new Error(rule);
}

async function collectsDeclared(stage: Stage): Promise<void> {
  for (const one of directions)
    if (stage.capture.bodies[one.direction]) await wholeBody(stage, one);
}

async function refusesOversize(stage: Stage): Promise<void> {
  for (const one of directions) {
    if (!stage.capture.bodies[one.direction]) continue;
    const size = new TextEncoder().encode(expected[one.field]).byteLength;
    const found = await observe(stage, one.wanted, size - 1);
    if (found.ends.length || !found.errors.length)
      throw new Error(`a capture must fail a ${one.direction} body over the limit, not cut it`);
  }
}

const disposed = 'a disposed capture must deliver nothing';

/** Disposes while the reply is still held back, then lets it arrive. */
async function disposeInFlight(stage: Stage): Promise<Probe> {
  if (!stage.hold) throw new Error('the fixture of a driver with exchanges must offer hold()');
  const cut = probe({ method: 'GET', response: stage.capture.bodies.response });
  const release = stage.hold();
  try {
    await whileArmed(stage, cut.listener, largest, async () => {
      await stage.send('GET');
      await until(() => cut.seen.started > 0, stage.timeoutMs, disposed);
    });
  } finally {
    release();
  }
  return cut;
}

async function silentAfterDispose(stage: Stage): Promise<void> {
  const done = probe({ method: 'GET' });
  await whileArmed(stage, done.listener, largest, async () => {
    await stage.send('GET');
    await until(() => done.ends.length > 0, stage.timeoutMs, disposed);
  });
  const ended = done.heard();
  const cut = await disposeInFlight(stage);
  await observe(stage, { method: 'GET' });
  // The held request had only started when its capture was disposed: that stays all it heard.
  if (done.heard() !== ended || cut.heard() !== 1) throw new Error(disposed);
}

const buttons = { GET: 'Send request', POST: 'Send body' } as const;

const stageOf = (
  page: WebPage,
  capture: ExchangeCapture,
  { hold, timeoutMs }: Pick<Stage, 'hold' | 'timeoutMs'>,
): Stage => ({
  capture,
  timeoutMs,
  hold,
  send: (method) =>
    page.locate({ by: 'role', role: 'button', name: buttons[method], exact: true }).click({
      timeoutMs,
    }),
});

interface Rule {
  readonly name: string;
  readonly keep: (stage: Stage) => Promise<void>;
}

const rules: readonly Rule[] = [
  { name: 'reports each captured exchange once, with its provenance', keep: reportsOnce },
  { name: 'captures the bodies it declares and no other', keep: collectsDeclared },
  { name: 'refuses a captured body over the limit', keep: refusesOversize },
  { name: 'delivers nothing after its capture is disposed', keep: silentAfterDispose },
];

/** The checks of passive exchange capture, on the fixture page. */
export function exchangeChecks(
  driver: WebDriver,
  fixture: WebConformanceFixture,
  timeoutMs: number,
): readonly WebConformanceCheck[] {
  return rules.map(({ name, keep }) => ({
    name,
    run: () =>
      run(
        withBrowser(driver, (browser) =>
          withContext(browser, (context) =>
            attempt(async () => {
              const page = await context.newPage();
              if (!page.exchanges) return;
              await page.goto(fixture.url);
              await keep(stageOf(page, page.exchanges, { hold: fixture.hold, timeoutMs }));
            }),
          ),
        ),
      ),
  }));
}
