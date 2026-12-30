import type { WebContract } from '../../../src/protocols/contracts/web';
import type { webContract } from '../../../src/protocols/contracts/web/schema';

// Assignable both ways, with every optional property required so a missing one is caught too.
type Full<T> = T extends object ? { [K in keyof T]-?: Full<T[K]> } : T;
declare const published: Full<WebContract>;
declare const validated: Full<typeof webContract.Type>;

export const fromSchema: Full<WebContract> = validated;
export const toSchema: Full<typeof webContract.Type> = published;
