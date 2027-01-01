import { expectTypeOf } from 'vitest';
import { web } from '../../../../../src/protocols/clients/web';
import type { WebClient, WebDriver } from '../../../../../src/protocols/clients/web';

const site = {
  home: {
    elements: {
      name: { locator: { by: 'label', label: 'Name' }, control: 'textInput' },
      search: { locator: { by: 'label', label: 'Search' } },
      greet: { locator: { by: 'role', role: 'button', name: 'Greet' } },
      more: { locator: { by: 'role', role: 'link', name: 'More' } },
      title: { locator: { by: 'role', role: 'heading', name: 'Home' } },
    },
  },
  user: {
    route: { parameters: ['id'] },
    marker: 'title',
    elements: { title: { locator: { by: 'testId', id: 'title' } } },
  },
} as const;

interface Native {
  readonly engine: 'fixture';
}
declare const driver: WebDriver<Native>;
const factory = web.bind(driver);
const signal = new AbortController().signal;
const handle = await factory(
  { url: 'http://localhost' },
  { binding: 'site', signal, outputRoot: '.tinfra' },
);

// With no model the client opens the root, and has no page names.
expectTypeOf(handle).toEqualTypeOf<WebClient<Native>>();
const root = await handle.open();
expectTypeOf(root.native).toEqualTypeOf<Native>();
await handle.open({ timeoutMs: 100, signal });
// @ts-expect-error no page is known without a model
await handle.open('home');

// The generated model is only a type: it is what a binding's view adds.
declare const client: WebClient<Native, typeof site>;
const home = await client.open('home', { timeoutMs: 100 });
expectTypeOf(home.native).toEqualTypeOf<Native>();
expectTypeOf(home.ui.name.text()).toEqualTypeOf<Promise<string>>();
await home.ui.name.fill('Ada');
await home.ui.name.waitFor({ text: 'Ada', timeoutMs: 100, signal });
await home.ui.greet.click();
await home.ui.more.click();
// @ts-expect-error a label alone does not prove a text input
await home.ui.search.fill('x');
// @ts-expect-error a button is not a text input
await home.ui.greet.fill('x');
// @ts-expect-error a heading is not clickable
await home.ui.title.click();
// @ts-expect-error unknown control
await home.ui.removed.text();
// @ts-expect-error unknown page
await client.open('removed');

const user = await home.goto('user', { id: '1' }, { timeoutMs: 100 });
await user.ui.title.text();
await user.at('home');
await client.open('user', { id: '1' });
// @ts-expect-error a missing parameter
await home.goto('user');
// @ts-expect-error a misspelled parameter
await home.at('user', { uid: '1' });
// @ts-expect-error an extra parameter
await client.open('user', { id: '1', other: '2' });
// @ts-expect-error a page without parameters takes none
await client.open('home', { id: '1' });

declare const either: 'home' | 'user';
// @ts-expect-error a union of names needs arguments that suit each page
await home.goto(either);
declare const plain: 'home';
await home.goto(plain);

// Completion offers the page names.
expectTypeOf<Parameters<typeof home.goto>[0]>().toEqualTypeOf<'home' | 'user'>();
