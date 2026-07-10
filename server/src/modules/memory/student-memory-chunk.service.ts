import { Injectable, Logger } from '@nestjs/common';
import { EmbeddingProvider } from '../../infrastructure/ai/providers/embedding.provider';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class StudentMemoryChunkService {
  private readonly logger = new Logger(StudentMemoryChunkService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly embedding: EmbeddingProvider,
  ) {}

  async insertWithEmbedding(input: {
    userId: string;
    content: string;
    chunkType: string;
    sourceEventId: string;
    conceptId?: string | null;
  }): Promise<string | null> {
    const trimmed = input.content.trim();
    if (trimmed.length < 12) return null;

    const vector = await this.embedding.embed(trimmed);
    if (!vector.length) return null;

    const row = await this.prisma.studentMemoryChunk.create({
      data: {
        userId: input.userId,
        conceptId: input.conceptId ?? null,
        content: trimmed,
        chunkType: input.chunkType,
        sourceEventId: input.sourceEventId,
      },
      select: { id: true },
    });

    const literal = `[${vector.join(',')}]`;
    await this.prisma.$executeRawUnsafe(
      `UPDATE student_memory_chunks SET embedding = $2::vector WHERE id = $1::uuid`,
      row.id,
      literal,
    );

    return row.id;
  }

  async searchBySimilarity(userId: string, query: string, limit = 5) {
    const trimmed = query.trim();
    if (trimmed.length < 3) return [];

    const vector = await this.embedding.embed(trimmed);
    if (!vector.length) return [];

    type Row = {
      id: string;
      content: string;
      chunk_type: string;
      concept_id: string | null;
      similarity: number;
    };

    const literal = `[${vector.join(',')}]`;
    const rows = await this.prisma.$queryRawUnsafe<Row[]>(
      `SELECT id, content, chunk_type, concept_id,
              1 - (embedding <=> $2::vector) AS similarity
       FROM student_memory_chunks
       WHERE user_id = $1 AND embedding IS NOT NULL
       ORDER BY embedding <=> $2::vector
       LIMIT $3`,
      userId,
      literal,
      limit,
    );

    return rows.map((row) => ({
      id: row.id,
      content: row.content,
      chunkType: row.chunk_type,
      conceptId: row.concept_id,
      similarity: Number(row.similarity),
    }));
  }
}
