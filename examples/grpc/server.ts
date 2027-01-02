// The gRPC service of the `grpc` example, on the port that Tinfra gives it in `PORT`.
import { GrpcStatusError, grpc } from 'tinfra/protocols';
import { Greeter } from '#greeter';

await grpc.serve(
  [
    grpc.handle(Greeter.method.greet, ({ name }) => {
      if (name === '') throw new GrpcStatusError(grpc.status.INVALID_ARGUMENT, 'name is required');
      return { message: `Hello, ${name}!` };
    }),
  ],
  { port: Number(process.env.PORT) },
);
