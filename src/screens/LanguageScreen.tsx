import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { ScreenProps } from '../navigation/types';
import { LANGUAGES, t, useLanguage } from '../i18n';
import { Row, Screen, Section } from '../ui/components';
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
    // Back first: the app redraws in the new language from Settings, not from this list.
    navigation.goBack();
    await setLanguage(code);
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
  check: { paddingStart: space.sm },
  note: { textAlign: 'center' },
});
