import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { privacyPolicy, termsOfService, type LegalBlock } from '../legal/documents';
import type { ScreenProps } from '../navigation/types';
import { Screen } from '../ui/components';
import { space, type, useColors } from '../theme';

/** Privacy Policy or Terms of Service, bundled so it opens offline and before sign-in. */
export function LegalScreen({ route }: ScreenProps<'Legal'>) {
  const c = useColors();
  const doc = route.params.doc === 'privacy' ? privacyPolicy : termsOfService;

  const render = (b: LegalBlock, i: number) =>
    typeof b === 'string' ? (
      <Text key={i} style={[type.callout, styles.para, { color: c.textPrimary }]}>
        {b}
      </Text>
    ) : (
      <View key={i} style={styles.list}>
        {b.list.map(item => (
          <View key={item} style={styles.item}>
            <Text style={[type.callout, { color: c.textSecondary }]} importantForAccessibility="no">
              •
            </Text>
            <Text style={[type.callout, styles.para, styles.flex, { color: c.textPrimary }]}>{item}</Text>
          </View>
        ))}
      </View>
    );

  return (
    <Screen>
      <Text style={[type.footnote, { color: c.textSecondary }]}>Effective {doc.effective}</Text>
      <View style={styles.section}>{doc.intro.map(render)}</View>
      {doc.sections.map(s => (
        <View key={s.heading} style={styles.section}>
          <Text style={[type.headline, { color: c.textPrimary }]} accessibilityRole="header">
            {s.heading}
          </Text>
          {s.blocks.map(render)}
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: space.sm, marginTop: space.md },
  para: { lineHeight: 22 },
  list: { gap: space.xs },
  item: { flexDirection: 'row', gap: space.sm, paddingStart: space.xs },
});
