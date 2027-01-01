// Run by trust.test.ts in a process of its own: certificates to trust are read at startup.
import { open } from 'tinfra';
import { network } from 'tinfra/resources';

const net = await open(network({ services: { bank: process.argv[2] } }));
const reply = await fetch(net.url.bank, { method: 'POST', body: 'secret' });
process.stdout.write(`${reply.status} ${await reply.text()}`);
await net.close();
