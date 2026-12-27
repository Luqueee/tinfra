import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { Effect, Result, Schema } from 'effect';
import type { Browser, BrowserContext, BrowserType, Page } from 'playwright-core';
import { attempt } from '../../web/driver';
import type { WebBrowser, WebContext, WebDriver } from '../../web/driver';
import { observeContext } from './event';
import { closing, execute, own, releaseStalePipes } from '../lifecycle';
import { chromeForTesting, loadBrowserTools } from '../shared/chrome-for-testing';
import { isExecutable, provisionChromium } from '../shared/provision';
import { wrapPage } from './page';

const bodyCapabilities = { request: false, response: false } as const;

function wrapContext(
  native: BrowserContext,
  release: () => Promise<void>,
  onClose: () => void,
): WebContext<Page> {
  const observation = observeContext(native);
  let closingContext: Promise<void> | undefined;
  const close = () =>
    (closingContext ??= execute(
      closing(async () => {
        const pending = observation.stop();
        await release();
        await pending;
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            observation.end();
            onClose();
          }),
        ),
      ),
    ));
  return {
    events: observation.events,
    newPage: () => execute(attempt(async () => wrapPage(await native.newPage()))),
    close,
    [Symbol.asyncDispose]: close,
  };
}

function wrapBrowser(native: Browser, release: () => Promise<void>): WebBrowser<Page> {
  const contexts = new Set<WebContext<Page>>();
  let closingBrowser: Promise<void> | undefined;
  const close = () =>
    (closingBrowser ??= execute(
      Effect.gen(function* () {
        const outcomes = yield* Effect.forEach(contexts, (context) =>
          Effect.result(closing(() => context.close())),
        );
        for (const outcome of outcomes) {
          if (Result.isFailure(outcome)) yield* Effect.fail(outcome.failure);
        }
      }).pipe(Effect.ensuring(Effect.orDie(closing(release)))),
    ));
  const newContext = (options?: Parameters<WebBrowser['newContext']>[0]) =>
    execute(
      Effect.gen(function* () {
        if (options?.bodies)
          return yield* Effect.fail(new Error('Body capture unavailable: request, response'));
        if (closingBrowser) return yield* Effect.fail(new Error('Browser is closed'));
        const resource = yield* own(
          attempt(() => native.newContext()),
          (context: BrowserContext) => closing(() => context.close()),
        );
        if (closingBrowser) {
          yield* closing(resource.close);
          return yield* Effect.fail(new Error('Browser is closed'));
        }
        const context = wrapContext(resource.value, resource.close, () => contexts.delete(context));
        contexts.add(context);
        return context;
      }),
    );
  return { bodyCapabilities, newContext, close, [Symbol.asyncDispose]: close };
}

function loadPeer() {
  // The SDK must not load during a cold import.
  return attempt(() => import('playwright-core')).pipe(
    Effect.mapError((error) => {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'ERR_MODULE_NOT_FOUND' &&
        error.message.includes('playwright-core')
      ) {
        return new Error(
          'Missing Tinfra dependency "playwright-core"; repair your Tinfra installation',
          {
            cause: error,
          },
        );
      }
      return error;
    }),
  );
}

const BrowserVersions = Schema.Struct({
  browsers: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      browserVersion: Schema.optionalKey(Schema.String),
    }),
  ),
});

function installChromium(sdk: string, key: string, parts: readonly string[]) {
  return Effect.gen(function* () {
    // When Playwright pins Chrome for Testing, use its official installer. The
    // Playwright 1.58 zip extractor stalls on Node 26 for those same archives.
    if (/^chrome-(?:linux64|mac-x64|mac-arm64|win32|win64)$/.test(parts[1] ?? '')) {
      const versions = yield* attempt(async () =>
        Schema.decodeUnknownSync(BrowserVersions)(
          JSON.parse(await readFile(join(sdk, 'browsers.json'), 'utf8')),
        ),
      );
      const version = versions.browsers.find(({ name }) => name === 'chromium')?.browserVersion;
      if (!version || !/^\d+(?:\.\d+){3}$/.test(version))
        return yield* Effect.fail(new Error('Invalid Playwright Chromium version metadata'));
      const browsers = yield* loadBrowserTools();
      const platform = browsers.detectBrowserPlatform();
      if (platform)
        return yield* provisionChromium({
          key: `${key}-cft`,
          ...chromeForTesting(browsers, platform, version),
        });
    }
    return yield* provisionChromium({
      key,
      executable: (root) => join(root, ...parts),
      install: (stage) => {
        const env: NodeJS.ProcessEnv = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: stage };
        for (const name of Object.keys(env))
          if (/^PLAYWRIGHT_.*DOWNLOAD_HOST$/.test(name)) delete env[name];
        return { entry: join(sdk, 'cli.js'), args: ['install', 'chromium', '--no-shell'], env };
      },
    });
  });
}

function chromiumExecutable(peer: Record<'chromium' | 'firefox' | 'webkit', BrowserType>) {
  return Effect.gen(function* () {
    const cached = yield* attempt(() => Promise.resolve(peer.chromium.executablePath())).pipe(
      Effect.mapError(
        (cause) =>
          new Error(
            `Playwright Chromium is unavailable on ${process.platform}/${process.arch}; check platform support`,
            { cause },
          ),
      ),
    );
    if (yield* isExecutable(cached)) return cached;

    const segments = cached.split(sep);
    const revision = segments.findIndex((part) => /^chromium(?:_[\w]+)*-\d+$/.test(part));
    if (revision < 0)
      return yield* Effect.fail(
        new Error(
          'Cannot determine the Playwright Chromium revision; repair your Tinfra installation',
        ),
      );
    const key = `playwright-${segments[revision]}-${process.platform}-${process.arch}`;
    const sdk = dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'));
    return yield* installChromium(sdk, key, segments.slice(revision)).pipe(
      Effect.mapError(
        (cause) =>
          new Error(
            'Could not provision Playwright Chromium; check network access and platform support, then retry',
            { cause },
          ),
      ),
    );
  });
}

function launchNative(
  peer: Record<'chromium' | 'firefox' | 'webkit', BrowserType>,
  name: 'chromium' | 'firefox' | 'webkit',
  headless?: boolean,
  executablePath?: string,
) {
  return attempt(() => {
    releaseStalePipes();
    return peer[name].launch({
      ...(headless === undefined ? {} : { headless }),
      ...(name === 'chromium' ? { chromiumSandbox: true } : {}),
      ...(executablePath === undefined ? {} : { executablePath }),
    });
  }).pipe(
    Effect.mapError((error) =>
      error instanceof Error && /executable doesn't exist/i.test(error.message)
        ? name === 'chromium'
          ? new Error(
              'Playwright Chromium executable is missing from the cache; remove the incomplete cache entry and retry',
              { cause: error },
            )
          : new Error(`Install the ${name} browser: npx playwright-core install ${name}`, {
              cause: error,
            })
        : error instanceof Error &&
            /shared librar|error while loading|host system is missing dependencies/i.test(
              error.message,
            )
          ? new Error(
              `Playwright ${name} requires missing OS libraries; install the vendor prerequisites for your system`,
              { cause: error },
            )
          : error,
    ),
  );
}

/**
 * A Playwright driver; the SDK and browser are loaded only at launch.
 * Aborting navigation closes the native page to stop it.
 */
export function playwright(): WebDriver {
  return {
    name: 'playwright',
    bodyCapabilities,
    launch: (options, { signal }) =>
      execute(
        Effect.gen(function* () {
          const peer = yield* loadPeer();
          const name = options.browser ?? 'chromium';
          const executablePath = name === 'chromium' ? yield* chromiumExecutable(peer) : undefined;
          const resource = yield* own(
            launchNative(peer, name, options.headless, executablePath),
            (browser: Browser) => closing(() => browser.close()),
          );
          return wrapBrowser(resource.value, resource.close);
        }),
        signal,
      ),
  };
}
