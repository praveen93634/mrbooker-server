import { timingSafeEqual } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router, type RequestHandler } from 'express';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { createMcpServer } from './server.js';

const verifyMcpApiKey: RequestHandler = (req, res, next) => {
  if (!env.MCP_API_KEY) {
    next();
    return;
  }

  const headerKey = req.header('x-api-key');
  const authHeader = req.header('authorization');
  const bearerKey = authHeader?.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : undefined;
  const presentedKey = headerKey?.trim() || bearerKey || '';

  const expectedBuffer = Buffer.from(env.MCP_API_KEY);
  const presentedBuffer = Buffer.from(presentedKey);

  if (
    expectedBuffer.length !== presentedBuffer.length ||
    !timingSafeEqual(expectedBuffer, presentedBuffer)
  ) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized MCP request',
      },
      id: null,
    });
    return;
  }

  next();
};

const handleStatelessMcpPost: RequestHandler = async (req, res) => {
  const callerPhoneHeader = req.header('x-caller-phone')?.trim();
  const server = createMcpServer({
    callerPhone: callerPhoneHeader || undefined,
  });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  const cleanup = () => {
    void transport.close();
    void server.close();
  };

  res.on('close', cleanup);

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    logger.error(
      {
        event: 'mcp.transport_error',
        requestId: res.getHeader('x-request-id'),
        err: error,
      },
      'Error handling Streamable HTTP MCP request',
    );

    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: 'Internal MCP server error',
        },
        id: null,
      });
    }
  }
};

const handleMethodNotAllowed: RequestHandler = (_req, res) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message: 'Method not allowed on stateless MCP endpoint',
    },
    id: null,
  });
};

export const mcpRouter = Router();

mcpRouter.use(verifyMcpApiKey);
mcpRouter.post('/', handleStatelessMcpPost);
mcpRouter.get('/', handleMethodNotAllowed);
mcpRouter.delete('/', handleMethodNotAllowed);
