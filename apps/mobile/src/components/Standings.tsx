import type { Standing } from '@quiz/shared';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/components/ui';

const MEDALS = ['🥇', '🥈', '🥉'];

export function Standings({ standings, me }: { standings: Standing[]; me: string }) {
  return (
    <View style={styles.list}>
      {standings.map((s) => (
        <View key={s.playerId} style={[styles.row, s.playerId === me && styles.me]}>
          <Text style={styles.rank}>{MEDALS[s.rank - 1] ?? s.rank}</Text>
          <Text style={[styles.name, s.status === 'left' && styles.left]} numberOfLines={1}>
            {s.nickname}
            {s.status === 'left' && ' (вышел)'}
            {s.status === 'disconnected' && ' (нет связи)'}
          </Text>
          <Text style={styles.score}>{s.score}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  me: { borderColor: colors.primary, backgroundColor: colors.selected },
  rank: { width: 32, fontSize: 20, textAlign: 'center', color: colors.muted, fontWeight: '700' },
  name: { flex: 1, fontSize: 17, color: colors.text },
  left: { color: colors.muted },
  score: { fontSize: 18, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
});
