// Talks to gRPC services (`client`), plays one inside a test (`serve`, `handle`) and types methods
// found at runtime.
export { client } from './client';
export { bidiStream, clientStream, serverStream, unary } from './methods';
export { handle, serve } from './server';
