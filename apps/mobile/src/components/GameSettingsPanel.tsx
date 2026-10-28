import {
  ANSWER_TIME_OPTIONS_SEC,
  QUESTION_COUNT_OPTIONS,
  type GameSettings,
  type TopicInfo,
} from '@quiz/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { Card, Chip, colors, ErrorText, Muted, styles as ui } from '@/components/ui';
import { fetchTopics } from '@/lib/api';
import { useGame } from '@/store/game';

/** Host edits; everyone else sees the same settings read-only. Changes apply immediately. */
export function GameSettingsPanel({
  settings,
  editable,
}: {
  settings: GameSettings;
  editable: boolean;
}) {
  const configure = useGame((s) => s.configure);
  const [topics, setTopics] = useState<TopicInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchTopics()
      .then((t) => !cancelled && setTopics(t))
      .catch(() => !cancelled && setError('Не удалось загрузить темы'));
    return () => {
      cancelled = true;
    };
  }, []);

  const update = async (patch: Partial<GameSettings>) => {
    setError(await configure({ ...settings, ...patch }));
  };

  const toggleTopic = (id: string) => {
    const topicIds = settings.topicIds.includes(id)
      ? settings.topicIds.filter((t) => t !== id)
      : [...settings.topicIds, id];
    void update({ topicIds });
  };

  const visibleTopics = editable ? topics : topics?.filter((t) => settings.topicIds.includes(t.id));

  return (
    <Card>
      <Text style={ui.label}>Темы</Text>
      {!topics && !error && <ActivityIndicator color={colors.primary} />}
      {visibleTopics?.length === 0 && <Muted>Ведущий ещё не выбрал темы</Muted>}
      {visibleTopics && visibleTopics.length > 0 && (
        <ChipRow>
          {visibleTopics.map((t) => (
            <Chip
              key={t.id}
              label={`${t.emoji} ${t.title}`}
              selected={settings.topicIds.includes(t.id)}
              onPress={editable ? () => toggleTopic(t.id) : undefined}
            />
          ))}
        </ChipRow>
      )}

      <Text style={ui.label}>Вопросов</Text>
      <ChipRow>
        {QUESTION_COUNT_OPTIONS.map((n) => (
          <Chip
            key={n}
            label={String(n)}
            selected={settings.questionCount === n}
            onPress={editable ? () => void update({ questionCount: n }) : undefined}
          />
        ))}
      </ChipRow>

      <Text style={ui.label}>Время на ответ</Text>
      <ChipRow>
        {ANSWER_TIME_OPTIONS_SEC.map((n) => (
          <Chip
            key={n}
            label={`${n} с`}
            selected={settings.answerTimeSec === n}
            onPress={editable ? () => void update({ answerTimeSec: n }) : undefined}
          />
        ))}
      </ChipRow>

      <Muted>Видео — в премиум-комнатах (скоро)</Muted>
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

function ChipRow({ children }: { children: ReactNode }) {
  return <View style={ui.row}>{children}</View>;
}
