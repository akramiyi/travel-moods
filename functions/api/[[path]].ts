import { routeApiRequest, type EdgeEnv, type WaitUntilFn } from '../../api/_lib/edgeHandlers';

export async function onRequest(context: {
  request: Request;
  env: EdgeEnv;
  waitUntil?: WaitUntilFn;
}): Promise<Response> {
  const waitUntil: WaitUntilFn | undefined =
    typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined;
  return routeApiRequest(context.request, context.env || {}, waitUntil);
}
