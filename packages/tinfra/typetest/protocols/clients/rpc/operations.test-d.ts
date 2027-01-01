import { status } from '../../../../src/protocols/clients/rpc/client';
import { client } from '../../../../src/protocols/clients/rpc/members';
import type { Probe } from '../../../../test/protocols/clients/rpc/status/server';

declare const probe: Probe;
const security = { kind: 'insecure' } as const;
const managed = client({ baseUrl: 'http://localhost:1', security, service: probe });
const grouped = client({ baseUrl: 'http://localhost:1', security, services: { first: probe } });

export async function operations() {
  // @ts-expect-error a unary method has no open()
  managed.get.open({});
  // @ts-expect-error a streaming method has no call()
  await managed.watch.call({});
  // @ts-expect-error there is no such alias
  await grouped.second.get.call({});
  const result = await grouped.first.get.result({});
  // @ts-expect-error an unasserted result promises no message
  const unchecked: string = result.data.command;
  // @ts-expect-error nor does a status other than OK
  const refused: string = result.expectCode(status.ABORTED).data.command;
  const accepted: string = result.expectCode(status.OK).data.command;
  return [unchecked, refused, accepted];
}
