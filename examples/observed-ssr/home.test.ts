import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const id = (html: string) => html.match(/data-testid="render-id">([^<]+)<\/p>/)?.[1];

t.test(vitest)(
  'reuses an observed model for hydrated SSR',
  { needs: ['site'] },
  async ({ site }) => {
    const html = await (await fetch(site.url)).text();
    const first = id(html);
    expect(html).toMatch(/<input\b[^>]*\bdisabled=""/);
    expect(html).toMatch(/<button\b[^>]*\bdisabled=""/);
    const second = id(await (await fetch(site.url)).text());
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    const page = await site.client.open('page-root');
    expect(await page.text('element-testid-render-id-5299cf847daf')).toBeTruthy();
    // Playwright's fill waits for the input to become enabled after hydration.
    await page.fill('element-textbox-your-name', 'Ada');
    await page.click('element-button-greet');
    expect(await page.text('element-testid-greeting-18f6b0200b6f')).toBe('Hello, Ada!');
  },
);
