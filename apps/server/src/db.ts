import { PrismaPg } from '@prisma/adapter-pg';
import type { TopicInfo } from '@quiz/shared';

import type { GameQuestion, QuestionSource } from './game/questions';
import { PrismaClient } from './generated/prisma/client';

export function createPrisma(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

export class PrismaQuestionSource implements QuestionSource {
  constructor(private readonly prisma: PrismaClient) {}

  async listTopics(): Promise<TopicInfo[]> {
    const topics = await this.prisma.topic.findMany({
      where: { isActive: true },
      orderBy: { title: 'asc' },
      include: { _count: { select: { questions: true } } },
    });
    return topics.map((t) => ({
      id: t.id,
      slug: t.slug,
      title: t.title,
      emoji: t.emoji,
      questionCount: t._count.questions,
    }));
  }

  async questionsForTopics(topicIds: readonly string[]): Promise<GameQuestion[]> {
    const rows = await this.prisma.question.findMany({
      where: { topicId: { in: [...topicIds] }, topic: { isActive: true } },
      include: { topic: { select: { id: true, title: true, emoji: true } } },
    });
    return rows.map((q) => ({
      id: q.id,
      text: q.text,
      options: q.options,
      correctIndex: q.correctIndex,
      topic: q.topic,
      // Stage 2 serves audio files; until then clients play nothing.
      audioUrl: null,
    }));
  }
}
