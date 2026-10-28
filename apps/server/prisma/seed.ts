// Question seeds: prisma/seed/questions/*.json, one file per topic (SPEC section 5).
// Idempotent: topics are upserted by slug, questions by their stable id (so audioPath survives
// re-seeding), and questions removed from a file are deleted.
// In the JSON files the first option is the correct one; the server shuffles options per game.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OPTIONS_PER_QUESTION } from '@quiz/shared';
import { z } from 'zod';

import { createPrisma } from '../src/db';

const topicFileSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  emoji: z.string().min(1),
  questions: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9-]+$/),
        text: z.string().min(5),
        options: z
          .array(z.string().min(1))
          .length(OPTIONS_PER_QUESTION)
          .refine((o) => new Set(o).size === o.length, 'Options must be unique'),
        correctIndex: z
          .number()
          .int()
          .min(0)
          .max(OPTIONS_PER_QUESTION - 1),
        difficulty: z.number().int().min(1).max(3).default(1),
        source: z.string().optional(),
      }),
    )
    .min(1),
});

const dir = join(import.meta.dirname, 'seed', 'questions');
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort();

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const prisma = createPrisma(url);

const seenIds = new Set<string>();
try {
  for (const file of files) {
    const data = topicFileSchema.parse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    for (const q of data.questions) {
      if (seenIds.has(q.id)) throw new Error(`${file}: duplicate question id ${q.id}`);
      seenIds.add(q.id);
    }

    const topic = await prisma.topic.upsert({
      where: { slug: data.slug },
      create: { slug: data.slug, title: data.title, emoji: data.emoji },
      update: { title: data.title, emoji: data.emoji },
    });
    await prisma.$transaction([
      ...data.questions.map(({ id, ...q }) => {
        const fields = { ...q, source: q.source ?? null, topicId: topic.id };
        return prisma.question.upsert({ where: { id }, create: { id, ...fields }, update: fields });
      }),
      prisma.question.deleteMany({
        where: { topicId: topic.id, id: { notIn: data.questions.map((q) => q.id) } },
      }),
    ]);
    console.log(`${data.emoji} ${data.title}: ${data.questions.length} questions`);
  }
} finally {
  await prisma.$disconnect();
}
