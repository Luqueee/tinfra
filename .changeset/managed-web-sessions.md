---
'tinfra': minor
'@tinfra/cli': minor
'@tinfra/kit': minor
---

Breaking: `webClient` is replaced by `web.bind` from `tinfra/protocols`.

```ts
// Before
(service({ command, listen: { port: 3100 }, ready }),
  { clientScope: 'test', client: webClient({ driver: playwright(), model: 'site', root }) });

// After: declare the endpoint the browser opens
(service({ command, listen: { port: 3100 }, endpoints: { url: { protocol: 'http' } }, ready }),
  { client: web.bind(playwright()) });
```

- The model is the binding's own generated model, and it is loaded on the first `open` of a page. Remove `model`, `root` and `clientScope`. One browser serves a whole worker, and each `open` is a new browser context.
- Import `project` from `.tinfra/project.mjs` in tests to get typed pages: `project.test(vitest)`.
- Use elements through `ui`: `home.fill('name', 'Ada')` is now `home.ui.name.fill('Ada')`, and the same for `click`, `text` and `waitFor`. Only buttons and links have `click`. Only text inputs have `fill`: in a declared contract, add `"control": "textInput"` to the element.
- `client.open()` without a page opens the root of the site. Use `goto` to navigate a tab and `at` to wait for the application to show a page. Pages that share a route pattern need a `marker`.
- `WebModels`, `WebClientPage` and the generated `registry.d.ts` are removed. Remove it from `include` in your `tsconfig.json`.
- Delete the generated folder of each web binding, for example `.tinfra/site`, and run `tinfra generate` or `tinfra test --generate` again. Models of the previous format are refused.

A binding added with `include(prefix, project)` now reads its generated files from the output folder of the project that includes it, which is where `generate` writes them. Before, a session outside `tinfra test` looked in the folder of the included project.
