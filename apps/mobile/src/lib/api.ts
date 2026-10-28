import type { TopicInfo } from '@quiz/shared';

import { SERVER_URL } from './socket';

export async function fetchTopics(): Promise<TopicInfo[]> {
  const res = await fetch(`${SERVER_URL}/topics`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { topics: TopicInfo[] };
  return body.topics;
}
