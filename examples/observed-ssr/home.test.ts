import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import { project } from './.tinfra/project.mjs';

const id = (html: string) => html.match(/data-testid="render-id">([^<]+)<\/p>/)?.[1];

project.test(vitest)('reuses an observed model for hydrated SSR', async ({ site }) => {
  const html = await (await fetch(site.url)).text();
  const first = id(html);
  expect(html).toMatch(/<input\b[^>]*\bdisabled=""/);
  expect(html).toMatch(/<button\b[^>]*\bdisabled=""/);
  const second = id(await (await fetch(site.url)).text());
  expect(first).toBeTruthy();
  expect(second).toBeTruthy();
  expect(second).not.toBe(first);
  const page = await site.client.open('page-root');
  expect(await page.ui['element-testid-render-id-5299cf847daf'].text()).toBeTruthy();
  // Playwright's fill waits for the input to become enabled after hydration.
  await page.ui['element-textbox-your-name'].fill('Ada');
  await page.ui['element-button-greet'].click();
  expect(await page.ui['element-testid-greeting-18f6b0200b6f'].text()).toBe('Hello, Ada!');
});
