import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, colors, Muted } from '@/components/ui';

/** Top-right menu during the game: leave to the main menu (with a confirmation step). */
export function GameMenu({ onLeave }: { onLeave: () => void }) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const close = () => {
    setOpen(false);
    setConfirming(false);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Меню"
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.trigger,
          { top: insets.top + 12 },
          pressed && { opacity: 0.6 },
        ]}
      >
        <View style={styles.bar} />
        <View style={styles.bar} />
        <View style={styles.bar} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.backdrop} onPress={close}>
          {/* Taps inside the sheet must not close it. */}
          <Pressable style={styles.sheet} onPress={() => {}}>
            {confirming ? (
              <>
                <Text style={styles.title}>Выйти из игры?</Text>
                <Muted>
                  Ваши очки останутся в таблице, но вернуться в эту игру уже не получится.
                </Muted>
                <Button title="Выйти" onPress={onLeave} />
                <Button title="Отмена" variant="ghost" onPress={close} />
              </>
            ) : (
              <>
                <Text style={styles.title}>Меню</Text>
                <Button title="Вернуться в игру" onPress={close} />
                <Button
                  title="Выйти в главное меню"
                  variant="secondary"
                  onPress={() => setConfirming(true)}
                />
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    position: 'absolute',
    right: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    zIndex: 10,
  },
  bar: { width: 16, height: 2, borderRadius: 1, backgroundColor: colors.text },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 24,
  },
  sheet: {
    backgroundColor: colors.card,
    borderRadius: 20,
    padding: 20,
    gap: 12,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
});
