import { expectTypeOf } from 'vitest';
import { z } from 'zod';
import { network } from '../../../src/infrastructure';
import { http } from '../../../src/protocols';
import type { HttpFault, HttpFaultSeen } from '../../../src/protocols';
import type { Fault } from '../../../src/protocols/checks';
import { open } from '../../../src/runtime/environment';

const contract = http.define({
  createInvoice: {
    method: 'POST',
    path: '/invoices/{id}',
    input: { body: z.object({ cents: z.string().transform(Number) }) },
    responses: { 201: undefined },
  },
  listInvoices: { method: 'GET', path: '/invoices', responses: { 200: undefined } },
  getInvoice: {
    method: 'GET',
    path: '/invoices/{id}',
    input: { path: z.object({ id: z.string() }), headers: z.object({ trace: z.string() }) },
    responses: { 200: undefined },
  },
});
const faults = http.faults(await open(network({ services: { billing: 'http://localhost:4001' } })));

const lost = faults.loseReply({
  operation: contract.createInvoice,
  when: (request) => {
    expectTypeOf(request.body).toEqualTypeOf<{ cents: number }>();
    return true;
  },
});
expectTypeOf(lost.once()).toEqualTypeOf<HttpFault>();
expectTypeOf(lost.once()).toExtend<Fault<HttpFaultSeen>>();

void faults.unreachable({
  operation: contract.listInvoices,
  when: (request) => {
    expectTypeOf(request.body).toBeUnknown();
    return true;
  },
});
void faults.unreachable({
  operation: contract.getInvoice,
  when: (request) => {
    expectTypeOf(request.body).toBeUnknown();
    return true;
  },
});
void faults.latency({
  path: '/invoices',
  delayMs: 10,
  when: (request) => {
    expectTypeOf(request.body).toBeUnknown();
    return true;
  },
});
// @ts-expect-error -- an operation already says its method and path.
void faults.loseReply({ operation: contract.createInvoice, method: 'POST' });
// @ts-expect-error -- `service` is one of the declared names.
void faults.loseReply({ service: 'ledger', path: '/invoices' });
