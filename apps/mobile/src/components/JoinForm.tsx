import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@quiz/shared';
import { useState } from 'react';
import { TextInput } from 'react-native';

import { Button, colors, ErrorText, styles as ui } from '@/components/ui';
import { useGame } from '@/store/game';

/** Keeps only characters that can appear in a room code. */
function normalizeCode(input: string): string {
  return [...input.toUpperCase()]
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .join('')
    .slice(0, ROOM_CODE_LENGTH);
}

export function JoinForm({
  nickname,
  code,
  onCodeChange,
  showCodeInput = true,
}: {
  nickname: string;
  code: string;
  onCodeChange?: (code: string) => void;
  showCodeInput?: boolean;
}) {
  const joinRoom = useGame((s) => s.joinRoom);
  const connection = useGame((s) => s.connection);
  const clearNotice = useGame((s) => s.clearNotice);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onJoin = async () => {
    clearNotice();
    setBusy(true);
    setError(await joinRoom(code, nickname));
    setBusy(false);
  };

  return (
    <>
      {showCodeInput && (
        <TextInput
          style={[ui.input, { letterSpacing: 4, fontSize: 22, fontWeight: '600' }]}
          value={code}
          onChangeText={(text) => onCodeChange?.(normalizeCode(text))}
          placeholder="ABC234"
          placeholderTextColor={colors.muted}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={ROOM_CODE_LENGTH}
        />
      )}
      <Button
        title="Войти в комнату"
        variant="secondary"
        onPress={onJoin}
        loading={busy}
        disabled={code.length !== ROOM_CODE_LENGTH || connection !== 'connected'}
      />
      <ErrorText>{error}</ErrorText>
    </>
  );
}
