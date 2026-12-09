import { Router } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { apiTokenStore, bearerToken } from '../apiTokens.js';
import { buildServer } from './server.js';

/**
 * MCP endpoint (Streamable HTTP, stateless, JSON responses).
 * The token is accepted in the URL (/mcp/<token>, for claude.ai custom connectors, which
 * cannot send headers) or as `Authorization: Bearer <token>` on /mcp (Claude Code...).
 * Tools call the app's own REST API over loopback with the same token, so every rule
 * (validation, ownership, Kanban stages, reminders) is the one the web app uses.
 */
export function mcpRoutes(db) {
  const router = Router();
  const tokens = apiTokenStore(db);

  const loopbackApi = (req, token) => {
    const base = `http://127.0.0.1:${req.socket.localPort}/api`;
    return async (method, path, body) => {
      const res = await fetch(base + path, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (res.status === 204) return null;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
      return data;
    };
  };

  async function handle(req, res, token) {
    if (!tokens.verify(token)) {
      return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Jeton invalide ou révoqué.' }, id: null });
    }
    if (req.method !== 'POST') {
      // Stateless server: no SSE stream to resume, no session to delete.
      return res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Méthode non autorisée.' }, id: null });
    }
    const server = buildServer(loopbackApi(req, token));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  router.all('/', (req, res, next) => handle(req, res, bearerToken(req) ?? '').catch(next));
  router.all('/:token', (req, res, next) => handle(req, res, req.params.token).catch(next));
  return router;
}
