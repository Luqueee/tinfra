import { expect, it } from 'vitest';
import { generateWebModel } from '../../../../src/artifacts/generation/web/generate';

const generate = (input: unknown) =>
  generateWebModel({ id: 'web.json', bytes: new TextEncoder().encode(JSON.stringify(input)) });
const declared = { kind: 'declared', source: 'web.json' } as const;
const observed = { kind: 'observed', source: 'browser' } as const;
const page = {
  id: 'home',
  path: '/',
  provenance: declared,
  elements: [
    { id: 'login', provenance: declared, locator: { by: 'role', role: 'button', name: 'Log in' } },
    {
      id: 'observed-save',
      provenance: observed,
      locator: { by: 'role', role: 'button', name: 'Save', exact: true },
    },
    { id: 'dynamic', provenance: observed, opaque: 'No stable locator' },
  ],
};
const contract = { version: 1, protocol: 'web', pages: [page] };

it('generates literal bindings and retains opaque evidence deterministically', () => {
  const first = generate(contract);
  expect(generate(contract)).toEqual(first);
  expect(first.files['web.ts']).toContain('"login"');
  expect(first.files['web.ts']).toContain('No stable locator');
  expect(first.files['web.ts']).toContain('as const');
  expect(first.files['web.ts']?.split('export const facts')[0]).not.toContain('dynamic');
  expect(JSON.parse(first.files['web.json'] ?? '')).toEqual({
    home: {
      path: '/',
      elements: {
        login: { locator: { by: 'role', role: 'button', name: 'Log in' } },
        'observed-save': { locator: { by: 'role', role: 'button', name: 'Save', exact: true } },
      },
    },
  });
  const removed = generate({ ...contract, pages: [{ ...page, elements: [] }] });
  expect(removed.files['web.ts']).not.toContain('login');
  const reversed = generate({
    ...contract,
    pages: [{ ...page, elements: page.elements.toReversed() }],
  });
  expect(reversed.files['web.ts']).toBe(first.files['web.ts']);
});

it('rejects invalid input and reports both conflicting sources', () => {
  expect(() => generate({ ...contract, unexpected: true })).toThrow();
  expect(() =>
    generate({ ...contract, pages: [page, { ...page, path: '/other', provenance: observed }] }),
  ).toThrow('declared: web.json, path /; observed: browser, path /other');
  expect(() =>
    generate({ ...contract, pages: [{ ...page, elements: [page.elements[0], page.elements[0]] }] }),
  ).toThrow(/element identifier collision/);
  expect(() => generate({ ...contract, pages: [{ ...page, id: '__proto__' }] })).toThrow();
});

it('keeps discovered routes separate and compares only reviewed associations', () => {
  const declaredPage = { ...page, route: { pattern: '/users/:id', parameters: ['id'] } };
  const discovered = {
    subject: '/members/:id',
    route: { pattern: '/members/:id', parameters: ['id'] },
    provenance: { kind: 'static', source: 'app/members/[id]/page.tsx' },
  };
  const input = {
    ...contract,
    pages: [declaredPage],
    routeEvidence: [discovered],
    routeAssociations: [
      { pageId: 'home', subject: discovered.subject, source: discovered.provenance.source },
    ],
  };
  const output = generate(input).files['web.ts'] ?? '';
  expect(output.split('export const facts')[0]).toContain('/users/:id');
  expect(output.split('export const facts')[0]).not.toContain('/members/:id');
  expect(output).toContain('ROUTE_CONFLICT');
  expect(output).toContain('app/members/[id]/page.tsx');
  const unassociated = generate({ ...input, routeAssociations: [] }).files['web.ts'] ?? '';
  expect(unassociated).toContain('UNASSOCIATED_EVIDENCE');
  expect(unassociated).not.toContain('ROUTE_CONFLICT');
  const ambiguous =
    generate({ ...input, routeEvidence: [discovered, discovered] }).files['web.ts'] ?? '';
  expect(ambiguous).toContain('AMBIGUOUS_EVIDENCE');
  expect(ambiguous).not.toContain('ROUTE_CONFLICT');
  const missing = generate({ ...input, pages: [page] }).files['web.ts'] ?? '';
  expect(missing).toContain('MISSING_DECLARED_ROUTE');
  expect(missing).not.toContain('ROUTE_CONFLICT');
  const observedRoute = {
    ...discovered,
    subject: '/seen/:id',
    provenance: { kind: 'observed', source: 'browser' },
  };
  const mixed = { ...input, routeEvidence: [discovered, observedRoute] };
  expect(generate(mixed).files['web.ts']).toBe(
    generate({ ...mixed, routeEvidence: mixed.routeEvidence.toReversed() }).files['web.ts'],
  );
  expect(generate(mixed).files['web.ts']?.split('export const facts')[0]).not.toContain(
    '/seen/:id',
  );
});

it('keeps the facts that allow filling a control and telling pages apart', () => {
  const field = {
    id: 'name',
    provenance: declared,
    locator: { by: 'label', label: 'Name' },
    control: 'textInput',
  };
  const marked = { ...page, marker: 'name', elements: [field] };
  const generated = generate({ ...contract, pages: [marked] });
  expect(JSON.parse(generated.files['web.json'] ?? '')).toMatchObject({
    home: { marker: 'name', elements: { name: { control: 'textInput' } } },
  });
  expect(() => generate({ ...contract, pages: [{ ...page, marker: 'missing' }] })).toThrow(
    'no element missing',
  );
  expect(() => generate({ ...contract, pages: [{ ...page, marker: 'dynamic' }] })).toThrow(
    'no element dynamic',
  );
  expect(() =>
    generate({ ...contract, pages: [{ ...page, elements: [{ ...field, control: 'select' }] }] }),
  ).toThrow();
});
