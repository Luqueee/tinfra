import { composeInfra as compose } from 'tinfra/project';
import { log } from '../report';

export async function composeInfra(options: Parameters<typeof compose>[0]): Promise<void> {
  const path = await compose(options);
  log.success(`${options.check ? 'Up to date' : 'Wrote'} ${path}`);
}
