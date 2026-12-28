import { Machine, Network } from 'nestlet';

const url = 'https://github.com';
const probe = `wget -q -T 10 -O /dev/null ${url} && echo "reached ${url}" || echo "no network"`;
const text = new TextDecoder();

// A machine has no network unless you ask for one.
await using offline = await Machine.start({ image: 'alpine' });
process.stdout.write(text.decode((await offline.exec(probe)).stdout));

await using online = await Machine.start({ image: 'alpine' }, { network: Network.nat() });
process.stdout.write(text.decode((await online.exec(probe)).stdout));
