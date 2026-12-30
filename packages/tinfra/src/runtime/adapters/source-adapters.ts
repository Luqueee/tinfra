// The built-in readers of frameworks and frontends. Their parsers load when they read.
export { observeWebAdapter as observeWeb } from '../../protocols/clients/web';
export {
  expressSourceAdapter as express,
  fastifySourceAdapter as fastify,
  fiberSourceAdapter as fiber,
  ginSourceAdapter as gin,
  nextAppRouter,
  reactRouterFramework as reactRouter,
} from '../../sources';
