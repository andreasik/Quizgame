import type { RoomSnapshot } from '@quiz/shared';
import { StyleSheet, Text, View } from 'react-native';

import { colors, Muted, Screen } from '@/components/ui';
import { useServerTime } from '@/lib/useServerTime';

export function Countdown({ room }: { room: RoomSnapshot }) {
  const now = useServerTime(true);
  const left = Math.max(0, Math.ceil(((room.countdownEndsAt ?? now) - now) / 1000));
  return (
    <Screen>
      <View style={styles.center}>
        <Muted>Игра начинается</Muted>
        <Text style={styles.number}>{left || '🚀'}</Text>
        <Muted>
          {room.settings.questionCount} вопросов · {room.settings.answerTimeSec} с на ответ
        </Muted>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  number: { fontSize: 120, fontWeight: '800', color: colors.primary },
});
