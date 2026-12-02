/** Upload / list / delete documents and a debug search endpoint. */
import {
  BadRequestException, Body, Controller, Delete, Get, Param, Post, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { DocumentsService } from './documents.service';
import { RagSearchService } from './rag-search.service';

const SearchBody = z.object({ query: z.string().min(1), k: z.number().int().min(1).max(20).optional() });

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService, private readonly search: RagSearchService) {}

  @Get()
  list() {
    return this.documents.list();
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  async upload(
    @UploadedFile() file: { originalname: string; buffer: Buffer; mimetype: string } | undefined,
    @Body('title') title?: string,
  ) {
    if (!file) throw new BadRequestException('Missing file field "file"');
    try {
      return await this.documents.upload(file, title);
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.documents.remove(id);
    return { ok: true };
  }

  @Post('search')
  async testSearch(@Body() body: unknown) {
    const parsed = SearchBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.message);
    return { results: await this.search.search(parsed.data.query, parsed.data.k ?? 5) };
  }
}
