// Talks to gRPC services (`client`, and `bind` or `bindGenerated` for a managed one), plays one inside a test (`serve`, `handle`) and types methods
// found at runtime.
export { bind, bindGenerated } from './bind';
export { client, status } from './client';
export { bidiStream, clientStream, serverStream, unary } from './methods';
export { handle, serve } from './server';
