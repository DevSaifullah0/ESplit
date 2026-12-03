import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native';
import { Body, Screen, Section, Row } from '../ui/components';
import { type, useColors } from '../theme';

/** Shown when .env is missing values, instead of crashing at startup. */
export function SetupScreen({ problems }: { problems: string[] }) {
  const c = useColors();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <Screen>
        <Text style={[type.largeTitle, { color: c.textPrimary }]} accessibilityRole="header">
          ESplit needs configuring
        </Text>
        <Body secondary>
          Copy .env.example to .env, add your Supabase project URL and anon key, then rebuild the app.
        </Body>
        <Section title="Problems found">
          {problems.map(p => (
            <Row key={p} title={p} />
          ))}
        </Section>
      </Screen>
    </SafeAreaView>
  );
}
