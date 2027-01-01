import { Effect } from 'effect';
import { attempt, run } from '../driver';
import type { WebDriver } from '../driver';
import { launch } from './launch';
import { loadModel } from './model-artifact';

/** Populated by the project's generated web model declarations. */
export interface WebModels {}

type Elements<Model, Page extends keyof Model> = Model[Page] extends { readonly elements: infer E }
  ? keyof E & string
  : never;

export interface WebClientPage<Element extends string> {
  fill(element: Element, value: string): Promise<void>;
  click(element: Element): Promise<void>;
  text(element: Element): Promise<string>;
}

export interface WebClient<Model> extends AsyncDisposable {
  open<Page extends keyof Model & string>(
    page: Page,
  ): Promise<WebClientPage<Elements<Model, Page>>>;
}

interface FactoryContext {
  readonly signal: AbortSignal;
  readonly outputRoot?: string;
  readonly outputProject?: string;
  /** Set by `include`: the web model stays in the included project's own output. */
  readonly includedOutputRoot?: string;
}

/** The model of an included project is beside it, whatever output the run chose for its own. */
function modelOf(
  { root, model }: { readonly root: URL; readonly model: string },
  { outputRoot, outputProject, includedOutputRoot }: FactoryContext,
) {
  return includedOutputRoot === undefined
    ? loadModel(root, model, outputRoot, outputProject)
    : loadModel(root, model, includedOutputRoot);
}

/** Creates a test-scoped client factory without loading the generated model or launching a browser. */
export function webClient<Key extends Extract<keyof WebModels, string>>(options: {
  readonly driver: WebDriver;
  readonly model: Key;
  readonly root: URL;
}): (
  outputs: Readonly<Record<string, string>>,
  context: {
    readonly signal: AbortSignal;
    readonly outputRoot?: string;
    readonly outputProject?: string;
  },
) => Promise<WebClient<WebModels[Key]>> {
  return async (outputs, context: FactoryContext) => {
    const { signal } = context;
    const baseUrl = outputs['url'];
    if (baseUrl === undefined) throw new TypeError('A web client resource needs a url');
    const model = await modelOf(options, context);
    const browser = await launch(options.driver, { signal });
    return {
      async open<Page extends keyof WebModels[Key] & string>(
        id: Page,
      ): Promise<WebClientPage<Elements<WebModels[Key], Page>>> {
        const definition = model[id];
        if (!definition) throw new Error(`Unknown web page: ${id}`);
        return run(
          Effect.gen(function* () {
            const page = yield* attempt(() => browser.page({ baseUrl }));
            yield* Effect.gen(function* () {
              yield* Effect.try({ try: () => signal.throwIfAborted(), catch: (error) => error });
              yield* attempt(() => page.goto(definition.path, { signal }));
              yield* Effect.try({ try: () => signal.throwIfAborted(), catch: (error) => error });
            }).pipe(Effect.onError(() => Effect.ignore(attempt(() => page.close()))));
            const locate = (element: Elements<WebModels[Key], Page>) => {
              const locator = definition.elements[element];
              if (!locator) throw new Error(`Unknown web element ${String(element)} on ${id}`);
              return page.locate(locator);
            };
            return {
              fill: (element, value) => locate(element).fill(value),
              click: (element) => locate(element).click(),
              text: (element) => locate(element).text(),
            } satisfies WebClientPage<Elements<WebModels[Key], Page>>;
          }),
        );
      },
      [Symbol.asyncDispose]: () => browser.close(),
    };
  };
}
