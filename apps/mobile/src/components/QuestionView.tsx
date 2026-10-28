import type { RoomSnapshot } from '@quiz/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, Muted, Screen, styles as ui } from '@/components/ui';
import { useServerTime } from '@/lib/useServerTime';
import { useGame } from '@/store/game';

/** Question phase and its reveal: same layout, reveal colours the options and lists answers. */
export function QuestionView({ room }: { room: RoomSnapshot }) {
  const submitAnswer = useGame((s) => s.submitAnswer);
  const q = room.question;
  const reveal = room.phase === 'reveal' ? room.reveal : null;
  const now = useServerTime(!reveal);
  if (!q) return null;

  const started = now >= q.startsAt;
  const totalMs = q.endsAt - q.startsAt;
  const leftMs = Math.min(totalMs, Math.max(0, q.endsAt - now));
  const canAnswer = !reveal && started && leftMs > 0 && room.myAnswer === null;
  const active = room.players.filter((p) => p.status === 'connected');
  const myPoints = reveal?.answers[room.me]?.points;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <Muted>
          {q.topic.emoji} {q.topic.title}
        </Muted>
        <Muted>
          {q.index + 1} / {q.total}
        </Muted>
      </View>

      <View style={styles.timerTrack}>
        <View
          style={[
            styles.timerFill,
            { width: `${reveal ? 0 : (leftMs / totalMs) * 100}%` },
            leftMs < 3000 && { backgroundColor: colors.wrong },
          ]}
        />
      </View>

      <Text style={styles.question}>{q.text}</Text>

      <View style={styles.options}>
        {q.options.map((option, i) => {
          const isMine = room.myAnswer === i;
          const isCorrect = reveal?.correctIndex === i;
          return (
            <Pressable
              key={i}
              disabled={!canAnswer}
              onPress={() => void submitAnswer(i)}
              style={({ pressed }) => [
                styles.option,
                isMine && styles.optionMine,
                reveal && isCorrect && styles.optionCorrect,
                reveal && isMine && !isCorrect && styles.optionWrong,
                pressed && canAnswer && { opacity: 0.8 },
                !reveal && !started && { opacity: 0.6 },
              ]}
            >
              <Text
                style={[
                  styles.optionText,
                  reveal && (isCorrect || isMine) && styles.optionTextOnColor,
                ]}
              >
                {option}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {!reveal && (
        <Muted>
          {!started
            ? 'Приготовьтесь…'
            : `${Math.ceil(leftMs / 1000)} с · ответили ${room.answeredPlayerIds.length} из ${active.length}`}
        </Muted>
      )}

      {reveal && (
        <View style={styles.reveal}>
          <Text style={styles.result}>
            {myPoints === undefined
              ? 'Вы не ответили'
              : myPoints > 0
                ? `Верно! +${myPoints}`
                : 'Неверно'}
          </Text>
          <Text style={ui.label}>Кто что ответил</Text>
          {room.players
            .filter((p) => p.status !== 'left')
            .map((p) => {
              const a = reveal.answers[p.id];
              return (
                <View key={p.id} style={styles.answerRow}>
                  <Text style={styles.answerName} numberOfLines={1}>
                    {p.nickname}
                  </Text>
                  <Text
                    style={[
                      styles.answerValue,
                      { color: a && a.points > 0 ? colors.correct : colors.muted },
                    ]}
                    numberOfLines={1}
                  >
                    {a ? `${q.options[a.optionIndex]} · +${a.points}` : '—'}
                  </Text>
                </View>
              );
            })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between' },
  timerTrack: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  timerFill: { height: '100%', backgroundColor: colors.primary },
  question: { fontSize: 24, fontWeight: '700', color: colors.text, lineHeight: 31 },
  options: { gap: 10 },
  option: {
    minHeight: 56,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.border,
  },
  optionMine: { borderColor: colors.primary, backgroundColor: colors.selected },
  optionCorrect: { backgroundColor: colors.correct, borderColor: colors.correct },
  optionWrong: { backgroundColor: colors.wrong, borderColor: colors.wrong },
  optionText: { fontSize: 18, color: colors.text },
  optionTextOnColor: { color: '#fff', fontWeight: '600' },
  reveal: { gap: 8 },
  result: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    marginVertical: 4,
  },
  answerRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  answerName: { fontSize: 16, color: colors.text, flexShrink: 1 },
  answerValue: { fontSize: 16, flexShrink: 1, textAlign: 'right' },
});
