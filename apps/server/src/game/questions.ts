import type { TopicInfo } from '@quiz/shared';

/** A question as the room uses it. `correctIndex` never leaves the server before reveal. */
export interface GameQuestion {
  id: string;
  text: string;
  options: string[];
  correctIndex: number;
  topic: { id: string; title: string; emoji: string };
  audioUrl: string | null;
}

export interface QuestionSource {
  listTopics(): Promise<TopicInfo[]>;
  /** All questions of the given (active) topics. The room picks and shuffles. */
  questionsForTopics(topicIds: readonly string[]): Promise<GameQuestion[]>;
}

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Same question with options in random order, `correctIndex` remapped. */
export function shuffleOptions(q: GameQuestion, rng: Rng = Math.random): GameQuestion {
  const order = shuffle(
    q.options.map((_, i) => i),
    rng,
  );
  return {
    ...q,
    options: order.map((i) => q.options[i]!),
    correctIndex: order.indexOf(q.correctIndex),
  };
}

/**
 * Picks up to `count` questions, balanced across topics (round-robin over shuffled
 * per-topic pools), then shuffles the order and each question's options.
 */
export function pickQuestions(
  pool: readonly GameQuestion[],
  count: number,
  rng: Rng = Math.random,
): GameQuestion[] {
  const byTopic = new Map<string, GameQuestion[]>();
  for (const q of pool) {
    const list = byTopic.get(q.topic.id) ?? [];
    list.push(q);
    byTopic.set(q.topic.id, list);
  }
  const queues = shuffle([...byTopic.values()], rng).map((qs) => shuffle(qs, rng));

  const picked: GameQuestion[] = [];
  while (picked.length < count && queues.some((q) => q.length > 0)) {
    for (const queue of queues) {
      const q = queue.shift();
      if (q && picked.length < count) picked.push(q);
    }
  }
  return shuffle(picked, rng).map((q) => shuffleOptions(q, rng));
}

/** In-memory source for tests and local experiments. */
export class StaticQuestionSource implements QuestionSource {
  constructor(
    private readonly topics: TopicInfo[],
    private readonly questions: GameQuestion[],
  ) {}

  async listTopics(): Promise<TopicInfo[]> {
    return this.topics;
  }

  async questionsForTopics(topicIds: readonly string[]): Promise<GameQuestion[]> {
    return this.questions.filter((q) => topicIds.includes(q.topic.id));
  }
}
