import { routeApiRequest, type EdgeEnv } from '../../api/_lib/edgeHandlers';

export async function onRequest(context: { request: Request; env: EdgeEnv }): Promise<Response> {
  return routeApiRequest(context.request, context.env || {});
}
