import { handleCatalogRequest } from '../_lib/edgeHandlers.js';
import { runEdgeHandlerInNode } from '../_lib/vercelAdapter.js';

export default function handler(req: any, res: any) {
  return runEdgeHandlerInNode(req, res, handleCatalogRequest);
}
