import type { RoomSnapshot } from '@quiz/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, colors, Muted, Screen, styles as ui } from '@/components/ui';
import { useServerTime } from '@/lib/useServerTime';
import { useGame } from '@/store/game';

/**
 * Question phase and its reveal: same layout. The reveal colours the options, shows who answered
 * what with the standings, and waits for "Продолжить".
 */
export function QuestionView({ room }: { room: RoomSnapshot }) {
  const submitAnswer = useGame((s) => s.submitAnswer);
  const continueGame = useGame((s) => s.continueGame);
  const q = room.question;
  const reveal = room.phase === 'reveal' ? room.reveal : null;
  const now = useServerTime(true, reveal ? 250 : 100);
  if (!q) return null;

  const started = now >= q.startsAt;
  const totalMs = q.endsAt - q.startsAt;
  const leftMs = Math.min(totalMs, Math.max(0, q.endsAt - now));
  const canAnswer = !reveal && started && leftMs > 0 && room.myAnswer === null;
  const active = room.players.filter((p) => p.status === 'connected');
  const myPoints = reveal?.answers[room.me]?.points;
  const iAmReady = room.readyPlayerIds.includes(room.me);
  const readyCount = active.filter((p) => room.readyPlayerIds.includes(p.id)).length;
  const isLast = q.index === q.total - 1;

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
          <Button
            title={iAmReady ? 'Ждём остальных…' : isLast ? 'К итогам' : 'Продолжить'}
            variant={iAmReady ? 'secondary' : 'primary'}
            disabled={iAmReady}
            onPress={() => void continueGame()}
          />
          <Muted>
            Готовы {readyCount} из {active.length} · дальше через{' '}
            {Math.max(0, Math.ceil((reveal.continueBy - now) / 1000))} с
          </Muted>

          <Text style={ui.label}>Таблица</Text>
          {reveal.standings.map((s) => {
            const a = reveal.answers[s.playerId];
            return (
              <View key={s.playerId} style={[styles.row, s.playerId === room.me && styles.rowMe]}>
                <Text style={styles.rank}>{s.rank}</Text>
                <View style={styles.rowMain}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {s.nickname}
                    {s.status === 'left' && ' (вышел)'}
                  </Text>
                  <Text style={styles.rowAnswer} numberOfLines={1}>
                    {a ? q.options[a.optionIndex] : 'нет ответа'}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.gain,
                    { color: a && a.points > 0 ? colors.correct : colors.muted },
                  ]}
                >
                  +{a?.points ?? 0}
                </Text>
                <Text style={styles.total}>{s.score}</Text>
              </View>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Leaves room for the menu button in the top-right corner.
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingRight: 48 },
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowMe: { borderColor: colors.primary, backgroundColor: colors.selected },
  rank: { width: 20, fontSize: 16, fontWeight: '700', color: colors.muted, textAlign: 'center' },
  rowMain: { flex: 1 },
  rowName: { fontSize: 16, color: colors.text },
  rowAnswer: { fontSize: 13, color: colors.muted },
  gain: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  total: {
    minWidth: 44,
    textAlign: 'right',
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
});
