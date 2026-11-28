import http from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { DomainError } from '../store.mjs';
import { createConnectorServer } from './connector-tools.mjs';

// The Mesh port: a listener of its own, beside DevMate's ports and apart from them, with one route, /mesh/mcp. A
// request is answered only with a connector credential (Authorization: Bearer dmm_…), looked up anew every time: there
// is no "no credential is the owner" here, from this computer neither. A route from outside forwards to this port and
// to nothing else of DevMate's.
export const MESH_PATH = '/mesh/mcp';
export const DEFAULT_MESH_PORT = 8790;
// A task is at most 16 KB; what a call carries besides is small.
const BODY_LIMIT = 256 * 1024;

// Every Authorization header of a request as it arrived: req.headers keeps the first of them and drops the others.
export const authorizationsOf = req => {
  const values = [];
  for (let index = 0; index < req.rawHeaders.length; index += 2) if (req.rawHeaders[index].toLowerCase() === 'authorization') values.push(req.rawHeaders[index + 1]);
  return values;
};

function refuse(res, status, code, message) {
  if (res.headersSent) return res.end();
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ ok: false, error: { code, message } }));
}

export const MESH_BODY_LIMIT = BODY_LIMIT;
/** What answers a connector: its own server, for the connector its credential names. */
export const meshServerFactory = hub => ({ authInfo }) => {
  const connectorId = authInfo?.extra?.meshConnector;
  if (!connectorId) throw new DomainError('unauthorized', 'A Mesh connector credential is required.');
  return createConnectorServer(hub, connectorId);
};
/**
 * One request to /mesh/mcp, by the Mesh's own rules, wherever it arrived (the Mesh port, or the public route of
 * DevMate's ingress, runtime/main.mjs): no browser page, one Authorization header, a live connector credential looked up
 * anew. handle: the MCP handler. challenge: a WWW-Authenticate value for a 401 (the public route where DevMate signs
 * the owner in, so that a connector is not sent to the owner's sign-in).
 */
export function meshRequestHandler({ hub, handle, log = () => {}, challenge = null }) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://mesh.invalid');
      if (url.pathname !== MESH_PATH) return refuse(res, 404, 'not_found', 'Only ' + MESH_PATH + ' is served on the Mesh port.');
      // A connector is a service, not a page in somebody's browser: what a browser sends is not answered.
      if (req.headers.origin !== undefined) return refuse(res, 403, 'invalid_origin', 'The Mesh port does not answer requests from a browser page.');
      if (authorizationsOf(req).length > 1) return refuse(res, 400, 'ambiguous_authorization', 'This request has more than one Authorization header. Send one.');
      const connector = hub.authenticate(req.headers.authorization);
      if (!connector) {
        if (challenge && !res.headersSent) res.setHeader('WWW-Authenticate', challenge);
        return refuse(res, 401, 'unauthorized', 'A valid Mesh connector credential is required: Authorization: Bearer dmm_… (the owner issues one with devmate mesh connector add).');
      }
      req.meshProbeServed = true;
      req.auth = { clientId: connector.id, scopes: ['mesh'], extra: { meshConnector: connector.id } };
      await handle(req, res);
    } catch (error) {
      log('Mesh request ' + req.method + ' ' + String(req.url).split('?')[0] + ': ' + (error.stack || error));
      refuse(res, 500, 'internal_error', 'The Mesh could not answer this request.');
    }
  };
}

// probed(nonce, 'mesh', outcome): a request with the mark of a gate's probe (X-DevMate-Mesh-Probe), and whether it was
// served or refused: the gate judges by this record, never by what the probe was answered.
export function createMeshListener({ hub, host = '127.0.0.1', port = DEFAULT_MESH_PORT, log = () => {}, probed = () => {} }) {
  const mcp = createMcpHandler(meshServerFactory(hub), { maxRequestBodySize: BODY_LIMIT });
  const answer = meshRequestHandler({ hub, handle: toNodeHandler(mcp, { maxRequestBodySize: BODY_LIMIT }), log });
  const server = http.createServer((req, res) => {
    const mark = req.headers['x-devmate-mesh-probe'];
    if (typeof mark === 'string' && mark) res.once('finish', () => probed(mark, 'mesh', req.meshProbeServed ? 'served' : 'refused'));
    return answer(req, res);
  });  return {
    server,
    listen: () => new Promise((resolve, reject) => {
      const failed = error => reject(error.code === 'EADDRINUSE' ? new DomainError('port_in_use', 'Port ' + port + ' on ' + host + ' is already used by another program. Name another one for the Mesh as mesh.port in config.json.') : error);
      server.once('error', failed);
      server.listen({ host, port }, () => { server.off('error', failed); resolve(server.address().port); });
    }),
    close: () => new Promise(resolve => {
      if (!server.listening) return resolve();
      server.close(() => resolve());
      server.closeAllConnections();
      mcp.close?.().catch?.(() => {});
    })
  };
}
