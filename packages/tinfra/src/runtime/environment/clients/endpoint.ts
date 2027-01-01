import type { ClientFactory } from './client';

/**
 * The endpoint a client factory needs, known before anything is acquired so that planning can refuse
 * a resource without it. Without `name` it takes `url` if that one speaks the protocol. The name of
 * an endpoint is also the name of the output that holds its address for the consumer.
 */
export interface EndpointRequirement<
  Protocol extends string = string,
  Name extends string = string,
> {
  readonly protocol: Protocol;
  readonly name?: Name;
}

export type EndpointClientFactory<
  Client,
  Protocol extends string = string,
  Name extends string = string,
  View = Client,
> = ClientFactory<Client, View> & { readonly endpoint: EndpointRequirement<Protocol, Name> };
