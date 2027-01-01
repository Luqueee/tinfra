import { observeWebAdapter, playwright, puppeteer } from '../../protocols/clients/web';
import type { WebDriver, WebObservationNotice } from '../../protocols/clients/web';
import { startedOutputs } from '../../runtime/environment';
import type { Bindings, Tinfra, WebBindingMetadata } from '../../runtime/environment';
import { resolveWebModel } from './discover';
import type { ResolvedWebModel } from './discover';

function loopbackPort(value: string | undefined, port: number): boolean {
  if (value === undefined) return false;
  try {
    const target = new URL(value);
    return (
      target.protocol === 'http:' &&
      target.port === String(port) &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
    );
  } catch {
    return false;
  }
}

function serviceDriver(
  driver: WebDriver,
  project: Tinfra<Bindings>,
  name: string,
  metadata: WebBindingMetadata,
): WebDriver {
  return {
    ...driver,
    launch: async (options, { signal }) => {
      const host = await project.runtime.host([name], { signal, preload: [name] });
      if (!loopbackPort(startedOutputs(host)[name]?.url, metadata.port)) {
        await host.close();
        throw new Error('The configured web service did not expose its fixed loopback HTTP port.');
      }
      try {
        const browser = await driver.launch(options, { signal });
        const close = async () => {
          try {
            await browser.close();
          } finally {
            await host.close();
          }
        };
        return new Proxy(browser, {
          get(target, property) {
            if (property === 'close' || property === Symbol.asyncDispose) return close;
            const value: unknown = Reflect.get(target, property, target);
            if (typeof value !== 'function') return value;
            const bound: unknown = value.bind(target);
            return bound;
          },
        });
      } catch (error) {
        await host.close();
        throw error;
      }
    },
  };
}

export async function observeConfiguredWeb(
  project: Tinfra<Bindings>,
  binding: { readonly name: string; readonly metadata: WebBindingMetadata },
  signal: AbortSignal,
  consent: (notice: WebObservationNotice) => boolean | Promise<boolean>,
): Promise<ResolvedWebModel> {
  const { name, metadata } = binding;
  const driver = metadata.driver === 'playwright' ? playwright() : puppeteer();
  const observer = observeWebAdapter(serviceDriver(driver, project, name, metadata), {
    target: `http://127.0.0.1:${metadata.port}/`,
    containsProtected: metadata.containsProtected,
    consent: (notice) =>
      consent({
        ...notice,
        risks: `${notice.risks} On first launch, the selected driver may download its pinned Chromium browser if it is not already available.`,
      }),
  });
  const model = await resolveWebModel(metadata.cwd, signal, observer, metadata.containsProtected);
  if (model.result.diagnostics.some(({ code }) => code === 'WEB-CONSENT-DENIED'))
    throw new Error(
      'Live web observation was not authorized: consent was denied; no service or browser was started.',
    );
  return model;
}
