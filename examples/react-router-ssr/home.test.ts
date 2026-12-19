import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import t from './tinfra.config';

const test = t.test(vitest);
const renderId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test(
  'renders fresh server values and initial semantics',
  { needs: ['routerSite'] },
  async ({ routerSite: site }) => {
    const first = await fetch(site.url);
    expect(first.ok).toBe(true);
    const html = await first.text();
    const firstId = html.match(/data-testid="render-id">([^<]+)<\/p>/)?.[1];
    expect(firstId).toMatch(renderId);
    expect(html).toContain('<h1>Server-rendered React Router</h1>');
    expect(html).toContain('Your name</label>');
    expect(html).toContain('Hello, stranger!');
    expect(html).toMatch(/<input\b[^>]*\bdisabled=""/);
    expect(html).toMatch(/<button\b[^>]*\bdisabled=""/);

    const second = await fetch(site.url);
    expect(second.ok).toBe(true);
    const secondId = (await second.text()).match(/data-testid="render-id">([^<]+)<\/p>/)?.[1];
    expect(secondId).toMatch(renderId);
    expect(secondId).not.toBe(firstId);

    const home = await site.client.open('page-root');
    expect(await home.text('element-heading-server-rendered-react-router')).toBe(
      'Server-rendered React Router',
    );
    expect(await home.text('element-testid-render-id-5299cf847daf')).toMatch(renderId);
    expect(await home.text('element-testid-greeting-18f6b0200b6f')).toBe('Hello, stranger!');
  },
);

test(
  'hydrates greetings and isolates open pages',
  { needs: ['routerSite'] },
  async ({ routerSite: site }) => {
    const home = await site.client.open('page-root');
    const other = await site.client.open('page-root');
    await home.fill('element-textbox-your-name', '  Ada  ');
    await home.click('element-button-greet');
    expect(await home.text('element-testid-greeting-18f6b0200b6f')).toBe('Hello, Ada!');
    expect(await other.text('element-testid-greeting-18f6b0200b6f')).toBe('Hello, stranger!');
    await home.fill('element-textbox-your-name', '   ');
    await home.click('element-button-greet');
    expect(await home.text('element-testid-greeting-18f6b0200b6f')).toBe('Hello, stranger!');
  },
);

test(
  'starts each test with a fresh greeting',
  { needs: ['routerSite'] },
  async ({ routerSite: site }) => {
    const home = await site.client.open('page-root');
    expect(await home.text('element-testid-greeting-18f6b0200b6f')).toBe('Hello, stranger!');
  },
);
