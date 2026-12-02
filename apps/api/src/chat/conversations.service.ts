/** Conversation CRUD and the read model the chat UI renders. */
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.conversation.findMany({ orderBy: { updatedAt: 'desc' }, take: 100 });
  }

  create(title?: string) {
    return this.prisma.conversation.create({ data: { title: title?.trim() || 'New conversation' } });
  }

  async getOrThrow(id: string) {
    const conversation = await this.prisma.conversation.findUnique({ where: { id } });
    if (!conversation) throw new NotFoundException(`Conversation ${id} not found`);
    return conversation;
  }

  async getWithMessages(id: string) {
    const conversation = await this.getOrThrow(id);
    const [messages, pendingActions] = await Promise.all([
      this.prisma.message.findMany({ where: { conversationId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.pendingAction.findMany({ where: { conversationId: id }, orderBy: { createdAt: 'asc' } }),
    ]);
    return {
      conversation,
      messages: messages.map((m) => ({ id: m.id, role: m.role, text: m.text, toolTrace: m.toolTrace, createdAt: m.createdAt })),
      pendingActions,
    };
  }
}
