# Project Guidelines for AI Agents

## Workflow Rule (Always Follow)
- **Always present a clear plan before writing or modifying code.** Wait for user confirmation before executing changes.

## Project Conventions
- **Module System**: ESM (`"type": "module"`) with `.js` extensions on relative TypeScript imports.
- **Function Style**: Use arrow functions consistently across `src/` (avoid `function` declarations).
- **Database**: Postgres (Supabase transaction pooler on port `6543` with `{ prepare: false }`) via Drizzle ORM. Apply Supabase Postgres best practices (`bigint` identity PKs, `timestamptz`, `text` + `CHECK` constraints, indexed FKs, partial indexes, RLS enabled, short transactions with advisory locks).
- **Validation & Responses**: Validate inputs with Zod; return consistent HTTP responses using `sendResponse` (`src/utils/response.ts`).
- **Logging & Monitoring**: Use `logger` (`src/utils/logger.ts`) and `src/utils/metrics.ts` instead of raw `console.*`. Keep logs free of sensitive secrets and unnecessary PII.
- **Architecture**: Keep business logic inside `src/modules/*` services so both REST controllers and MCP tools reuse the same code without duplication.
- **MCP**: Stateless Streamable HTTP mounted at `/mcp`. Keep `registerTool` / `registerResource` / `registerPrompt` implementations outside `capabilities` in `McpServer`.
- **API Docs**: Keep `src/http/openapi.ts` updated when adding or changing HTTP routes.
