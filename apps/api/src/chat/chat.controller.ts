/**
 * REST + SSE for the chat UI.
 *
 * POST /chat/conversations/:id/turns answers with `text/event-stream` and
 * writes one SSE frame per AgentEvent:
 *
 *     event: text_delta
 *     data: {"text":"Hel"}
 *     <blank line>
 *
 * If the browser disconnects, the AbortSignal cancels the in-flight Anthropic
 * stream so we stop paying for tokens nobody will read.
 */
import { Body, Controller, Get, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AgentService } from '../agent/agent.service';
import { AgentEvent } from '../agent/agent.events';
import { ConversationsService } from './conversations.service';

const TurnBody = z.object({ message: z.string().trim().min(1).max(8000) });
const CreateBody = z.object({ title: z.string().max(120).optional() }).default({});

@Controller('chat')
export class ChatController {
  constructor(private readonly conversations: ConversationsService, private readonly agent: AgentService) {}

  @Get('conversations')
  list() {
    return this.conversations.list();
  }

  @Post('conversations')
  create(@Body() body: unknown) {
    const parsed = CreateBody.parse(body ?? {});
    return this.conversations.create(parsed.title);
  }

  @Get('conversations/:id')
  get(@Param('id') id: string) {
    return this.conversations.getWithMessages(id);
  }

  @Post('conversations/:id/turns')
  async turn(@Param('id') id: string, @Body() body: unknown, @Req() req: Request, @Res() res: Response) {
    const parsed = TurnBody.safeParse(body);
    if (!parsed.success) {
      res.status(400).json({ message: parsed.error.issues.map((i) => i.message).join('; ') });
      return;
    }
    await this.conversations.getOrThrow(id);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // tell nginx-style proxies not to buffer
    res.flushHeaders();

    const abort = new AbortController();
    req.on('close', () => abort.abort());

    const write = (e: AgentEvent) => {
      if (res.writableEnded) return;
      res.write(`event: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`);
    };

    try {
      await this.agent.runTurn(id, parsed.data.message, write, abort.signal);
    } finally {
      res.end();
    }
  }
}
