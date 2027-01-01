/** A small single-page application and the contract that describes it. */
const declared = { kind: 'declared', source: 'web.json' } as const;

const element = (id: string, locator: object, control?: 'textInput') => ({
  id,
  provenance: declared,
  locator,
  ...(control ? { control } : {}),
});
const testId = (id: string) => element(id, { by: 'testId', id });
const button = (id: string, name: string) => element(id, { by: 'role', role: 'button', name });

const page = (id: string, path: string, elements: readonly object[], extra: object = {}) => ({
  id,
  path,
  provenance: declared,
  elements,
  ...extra,
});

export const contract = {
  version: 1,
  protocol: 'web',
  pages: [
    page('home', '/', [
      element('name', { by: 'label', label: 'Name' }, 'textInput'),
      element('code', { by: 'testId', id: 'code' }, 'textInput'),
      button('greet', 'Greet'),
      button('replace', 'Replace'),
      element('dashboard', { by: 'role', role: 'link', name: 'Dashboard' }),
      testId('greeting'),
      testId('twice'),
    ]),
    page('dashboard', '/dashboard', [testId('welcome')]),
    page('user', '/users/:id', [testId('userId')], {
      route: { pattern: '/users/:id', parameters: ['id'] },
    }),
  ],
};

interface Button {
  readonly locator: { readonly by: 'role'; readonly role: 'button' };
}
interface Link {
  readonly locator: { readonly by: 'role'; readonly role: 'link' };
}
interface Field {
  readonly locator: object;
  readonly control: 'textInput';
}
interface Shown {
  readonly locator: object;
}

/** What the generated `web.ts` of the contract says to the types. */
export interface SpaModel {
  readonly home: {
    readonly elements: {
      readonly name: Field;
      readonly code: Field;
      readonly greet: Button;
      readonly replace: Button;
      readonly dashboard: Link;
      readonly greeting: Shown;
      readonly twice: Shown;
    };
  };
  readonly dashboard: { readonly elements: { readonly welcome: Shown } };
  readonly user: {
    readonly route: { readonly parameters: readonly ['id'] };
    readonly elements: { readonly userId: Shown };
  };
  readonly [page: string]: {
    readonly elements: Readonly<Record<string, object>>;
    readonly route?: { readonly parameters: readonly string[] };
  };
}

// The input of `home` stays disabled for a while, as a server-rendered page does before hydration.
export const document = `<!doctype html><main></main><script>
const main = window.document.querySelector('main');
const set = (id, text) => (window.document.querySelector('[data-testid=' + id + ']').textContent = text);
function home() {
  main.innerHTML = \`<label>Name <input disabled></label>
    <label>Code <input data-testid="code" readonly value="fixed"></label>
    <button id="greet">Greet</button><button id="replace">Replace</button>
    <a href="/dashboard">Dashboard</a><p data-testid="greeting"></p>
    <p data-testid="twice">a</p><p data-testid="twice">b</p>\`;
  set('greeting', 'Loading');
  setTimeout(() => {
    main.querySelector('input').disabled = false;
    set('greeting', 'Ready');
  }, 300);
  main.querySelector('#greet').onclick = () => {
    localStorage.setItem('name', main.querySelector('input').value);
    set('greeting', 'Hello, ' + localStorage.getItem('name'));
  };
  main.querySelector('#replace').onclick = () => {
    main.querySelector('label').outerHTML = '<button aria-label="Name">Name</button>';
    const next = window.document.createElement('button');
    next.textContent = 'Greet';
    next.onclick = () => set('greeting', 'Replaced');
    main.querySelector('#greet').replaceWith(next);
  };
  main.querySelector('a').onclick = (event) => {
    event.preventDefault();
    history.pushState({}, '', '/dashboard');
    render();
  };
}
function render() {
  const path = decodeURIComponent(location.pathname);
  if (path === '/') return home();
  const user = path.startsWith('/users/');
  main.innerHTML = '<p data-testid="' + (user ? 'userId' : 'welcome') + '"></p>';
  set(user ? 'userId' : 'welcome', user ? 'User ' + path.slice(7) : 'Welcome ' + localStorage.getItem('name'));
}
render();
</script>`;
