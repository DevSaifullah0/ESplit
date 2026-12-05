import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { ScreenProps } from '../navigation/types';
import { LANGUAGES, t, useLanguage } from '../i18n';
import { Row, Screen, Section } from '../ui/components';
import { showDialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { haptic } from '../ui/haptics';
import { space, type, useColors } from '../theme';

/** Every language, each in its own script, with the English name beneath. */
export function LanguageScreen({ navigation }: ScreenProps<'Language'>) {
  const c = useColors();
  const { language, setLanguage } = useLanguage();
  const [busy, setBusy] = useState<string | null>(null);

  const choose = async (code: string) => {
    if (code === language || busy) {
      return;
    }
    haptic.selection();
    setBusy(code);
    const restart = await setLanguage(code);
    setBusy(null);
    if (restart) {
      showDialog(
        t('Restart ESplit'),
        t('Close ESplit and open it again to finish switching the layout direction.'),
        [{ text: t('OK') }],
      );
    } else {
      navigation.goBack();
    }
  };

  return (
    <Screen>
      <Section footer={t('Names, groups and amounts you enter stay as you typed them.')}>
        {LANGUAGES.map(l => (
          <Row
            key={l.code}
            title={l.name}
            subtitle={l.english === l.name ? undefined : l.english}
            onPress={() => choose(l.code)}
            accessibilityLabel={`${l.name}, ${l.english}`}
            right={
              busy === l.code ? (
                <ActivityIndicator color={c.link} />
              ) : l.code === language ? (
                <View style={styles.check}>
                  <Icon name="check" color={c.link} size={22} />
                </View>
              ) : null
            }
          />
        ))}
      </Section>
      <Text style={[type.footnote, styles.note, { color: c.textSecondary }]}>
        {t('Legal documents are in English.')}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  check: { paddingLeft: space.sm },
  note: { textAlign: 'center' },
});
