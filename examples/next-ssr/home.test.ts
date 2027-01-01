import { expect } from 'vitest';
import { vitest } from 'tinfra/vitest';
import { project } from './.tinfra/project.mjs';

const test = project.test(vitest);
const renderId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('renders fresh server values and initial semantics', async ({ site }) => {
  const first = await fetch(site.url);
  expect(first.ok).toBe(true);
  const html = await first.text();
  const firstId = html.match(/data-testid="render-id">([^<]+)<\/p>/)?.[1];
  expect(firstId).toMatch(renderId);
  expect(html).toContain('<h1>Server-rendered Next.js</h1>');
  expect(html).toContain('Your name</label>');
  expect(html).toContain('Hello, stranger!');

  const second = await fetch(site.url);
  expect(second.ok).toBe(true);
  const secondId = (await second.text()).match(/data-testid="render-id">([^<]+)<\/p>/)?.[1];
  expect(secondId).toMatch(renderId);
  expect(secondId).not.toBe(firstId);

  const home = await site.client.open('home');
  expect(await home.ui.heading.text()).toBe('Server-rendered Next.js');
  expect(await home.ui.renderId.text()).toMatch(renderId);
  expect(await home.ui.greeting.text()).toBe('Hello, stranger!');
});

test('hydrates greetings and isolates open pages', async ({ site }) => {
  const home = await site.client.open('home');
  const other = await site.client.open('home');
  await home.ui.name.fill('  Ada  ');
  await home.ui.greet.click();
  expect(await home.ui.greeting.text()).toBe('Hello, Ada!');
  expect(await other.ui.greeting.text()).toBe('Hello, stranger!');
  await home.ui.name.fill('   ');
  await home.ui.greet.click();
  expect(await home.ui.greeting.text()).toBe('Hello, stranger!');
});

test('starts each test with a fresh greeting', async ({ site }) => {
  const home = await site.client.open('home');
  expect(await home.ui.greeting.text()).toBe('Hello, stranger!');
});
