import worker, { type Env } from "../../worker";

export const onRequest = async (context: {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<any>) => void;
  passThroughOnException: () => void;
}): Promise<Response> => {
  return worker.fetch(context.request, context.env, {
    waitUntil: (promise: Promise<any>) => context.waitUntil(promise),
    passThroughOnException: () => context.passThroughOnException(),
  } as ExecutionContext);
};
