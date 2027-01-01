import type { FaultArming } from '../../checks';
import { invalid } from '../proxy/invalid';
import type { Activation, Setting } from './activation';
import type { Rule } from './rule';

/** What a network offers to its faults. */
export interface FaultHost {
  readonly services: readonly string[];
  /** Throws `network_busy` while another fault or scenario owns the network. */
  readonly arm: (rule: Rule, arming: FaultArming, found?: Setting['found']) => Activation;
}

/** Symbols of the registry are shared by every installed copy of the package. */
export const HOST = Symbol.for('tinfra.network.faults');

export function hostOf(net: object): FaultHost {
  const host = (net as { readonly [HOST]?: FaultHost })[HOST];
  if (host) return host;
  throw invalid('Faults need the network that `open(network(...))` or a project gives');
}
