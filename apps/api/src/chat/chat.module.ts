import { Module } from '@nestjs/common';
import { AgentService } from '../agent/agent.service';
import { ToolsModule } from '../tools/tools.module';
import { ChatController } from './chat.controller';
import { ConversationsService } from './conversations.service';

@Module({
  imports: [ToolsModule],
  controllers: [ChatController],
  providers: [ConversationsService, AgentService],
})
export class ChatModule {}
