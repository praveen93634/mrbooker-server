import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { logger } from '../utils/logger.js';

export const toToolSuccess = (message: string, data?: unknown): CallToolResult => ({
  content: [
    {
      type: 'text',
      text: JSON.stringify({
        ok: true,
        message,
        ...(data !== undefined ? { data } : {}),
      }),
    },
  ],
});

export const toToolError = (
  code: string,
  message: string,
  details?: unknown,
): CallToolResult => ({
  isError: true,
  content: [
    {
      type: 'text',
      text: JSON.stringify({
        ok: false,
        error: {
          code,
          message,
          ...(details !== undefined ? { details } : {}),
        },
      }),
    },
  ],
});

export const handleToolError = (toolName: string, error: unknown): CallToolResult => {
  logger.error(
    {
      event: 'mcp.tool_error',
      toolName,
      err: error,
    },
    'Unexpected error while executing MCP tool',
  );

  return toToolError('INTERNAL_ERROR', `Failed to execute ${toolName}`);
};
