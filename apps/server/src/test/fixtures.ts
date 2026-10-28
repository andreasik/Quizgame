import type { TopicInfo } from '@quiz/shared';

import { StaticQuestionSource, type GameQuestion } from '../game/questions';

export const TOPICS: TopicInfo[] = [
  { id: 'geo', slug: 'geography', title: 'География', emoji: '🌍', questionCount: 10 },
  { id: 'sci', slug: 'science', title: 'Наука', emoji: '🔬', questionCount: 10 },
];

/** Option "A" is always correct before shuffling, so tests can find it by text. */
export function makeQuestions(topicId: string, count: number): GameQuestion[] {
  const topic = TOPICS.find((t) => t.id === topicId)!;
  return Array.from({ length: count }, (_, i) => ({
    id: `${topicId}-${i}`,
    text: `${topic.title} #${i}`,
    options: ['A', 'B', 'C', 'D'],
    correctIndex: 0,
    topic: { id: topic.id, title: topic.title, emoji: topic.emoji },
    audioUrl: null,
  }));
}

export function makeSource(): StaticQuestionSource {
  return new StaticQuestionSource(TOPICS, [
    ...makeQuestions('geo', 10),
    ...makeQuestions('sci', 10),
  ]);
}
