/**
 * MCP (Model Context Protocol) server over Streamable HTTP at POST /mcp.
 *
 * Any MCP client (Claude Desktop, Claude Code, an IDE) can connect and call
 * the SAME tools the chat agent uses. Write tools still go through approval,
 * so an external agent can propose a job but a human must approve it in the UI.
 *
 * Stateless mode: a fresh McpServer + transport per request. Simple, no
 * session bookkeeping, fine for a demo. Auth is a static bearer token; the
 * README explains how OAuth (e.g. Auth0 as resource server) replaces it.
 */
import { Body, Controller, Delete, Get, Inject, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { APP_CONFIG, AppConfig } from '../config/app.config';
import { ToolRegistry } from '../tools/tool-registry';
import { ToolRunner } from '../tools/tool-runner';

@Controller('mcp')
export class McpController {
  constructor(
    private readonly registry: ToolRegistry,
    private readonly runner: ToolRunner,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post()
  async post(@Req() req: Request, @Res() res: Response, @Body() body: unknown) {
    this.authorize(req);
    const server = this.buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  // Stateless servers do not support SSE resumption or session deletion.
  @Get()
  get(@Res() res: Response) {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server)' }, id: null });
  }

  @Delete()
  delete(@Res() res: Response) {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server)' }, id: null });
  }

  private authorize(req: Request): void {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token || token !== this.config.mcpToken) throw new UnauthorizedException('Missing or invalid bearer token');
  }

  /** Register every registry tool on a new McpServer. */
  buildServer(): McpServer {
    const server = new McpServer({ name: 'opsagent', version: '0.1.0' });
    for (const tool of this.registry.list()) {
      // MCP wants a Zod *raw shape* ({ field: z.string() }), not a z.object().
      const shape = tool.inputSchema instanceof z.ZodObject ? tool.inputSchema.shape : {};
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: shape,
          annotations: { readOnlyHint: tool.kind === 'read', destructiveHint: false, title: tool.name },
        },
        async (args: unknown) => {
          const outcome = await this.runner.invoke(tool.name, args, { caller: 'mcp' });
          const text = JSON.stringify(outcome.ok ? outcome.output : { error: outcome.error }, null, 2);
          return { content: [{ type: 'text' as const, text }], isError: !outcome.ok };
        },
      );
    }
    return server;
  }
}
