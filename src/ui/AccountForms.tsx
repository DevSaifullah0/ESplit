import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../state/auth';
import { space, type, useColors } from '../theme';
import { Button, TextField } from './components';
import { richParts, t } from '../i18n/t';

const MIN_PASSWORD = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function message(e: unknown): string {
  return e instanceof Error && e.message ? e.message : t('Something went wrong. Try again.');
}

function FormError({ text }: { text: string | null }) {
  const c = useColors();
  return text ? (
    <Text style={[type.callout, { color: c.danger }]} accessibilityLiveRegion="polite" accessibilityRole="alert">
      {text}
    </Text>
  ) : null;
}

function Actions({ onCancel, submit }: { onCancel: () => void; submit: React.ReactNode }) {
  return (
    <View style={styles.actions}>
      <View style={styles.flex}>
        <Button label={t('Cancel')} kind="secondary" onPress={onCancel} />
      </View>
      <View style={styles.flex}>{submit}</View>
    </View>
  );
}

/** Current password, then the new one twice. */
export function PasswordForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { changePassword } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooShort = next.length > 0 && next.length < MIN_PASSWORD;
  const mismatch = again.length > 0 && again !== next;
  const ready = current.length > 0 && next.length >= MIN_PASSWORD && again === next && !busy;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, next);
      onDone();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.form}>
      <TextField label={t('Current password')} value={current} onChangeText={setCurrent} secureTextEntry secureToggle autoComplete="current-password" textContentType="password" autoFocus />
      <TextField
        label={t('New password')}
        value={next}
        onChangeText={setNext}
        secureTextEntry
        secureToggle
        autoComplete="new-password"
        textContentType="newPassword"
        helper={t('At least {count} characters.', { count: MIN_PASSWORD })}
        error={tooShort ? t('Use at least {count} characters.', { count: MIN_PASSWORD }) : null}
      />
      <TextField
        label={t('Confirm new password')}
        value={again}
        onChangeText={setAgain}
        secureTextEntry
        secureToggle
        autoComplete="new-password"
        textContentType="newPassword"
        error={mismatch ? t("Passwords don't match.") : null}
      />
      <FormError text={error} />
      <Actions onCancel={onCancel} submit={<Button label={t('Change password')} disabled={!ready} busy={busy} onPress={submit} />} />
    </View>
  );
}

/** New address and current password; then the 6-digit code sent to the new address. */
export function EmailForm({ currentEmail, onDone, onCancel }: { currentEmail: string; onDone: (email: string) => void; onCancel: () => void }) {
  const c = useColors();
  const { requestEmailChange, verifyEmailChange } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = email.trim();
  const same = trimmed.toLowerCase() === currentEmail.toLowerCase();
  const badEmail = trimmed.length > 0 && !EMAIL_RE.test(trimmed);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <View style={styles.form}>
        <Text style={[type.callout, { color: c.textSecondary }]}>
          {richParts(t('We sent a 6-digit code to [{email}]. Enter it to finish. Until then you still sign in with {current}.', { email: sentTo, current: currentEmail })).map((p, i) =>
            typeof p === 'string' ? p : <Text key={i} style={{ color: c.textPrimary }}>{p.text}</Text>,
          )}
        </Text>
        <TextField
          label={t('Code')}
          value={code}
          onChangeText={v => setCode(v.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          autoFocus
        />
        <FormError text={error} />
        <Actions
          onCancel={onCancel}
          submit={
            <Button
              label={t('Confirm')}
              disabled={code.length !== 6 || busy}
              busy={busy}
              onPress={() => run(async () => {
                await verifyEmailChange(sentTo, code);
                onDone(sentTo);
              })}
            />
          }
        />
        <Button label={t('Send a new code')} kind="plain" disabled={busy} onPress={() => run(() => requestEmailChange(password, sentTo))} />
      </View>
    );
  }

  return (
    <View style={styles.form}>
      <TextField
        label={t('New email')}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        autoFocus
        error={badEmail ? t('Enter a valid email address.') : same ? t('This is already your email.') : null}
      />
      <TextField
        label={t('Current password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        secureToggle
        autoComplete="current-password"
        textContentType="password"
      />
      <FormError text={error} />
      <Actions
        onCancel={onCancel}
        submit={
          <Button
            label={t('Send code')}
            disabled={!trimmed || badEmail || same || !password || busy}
            busy={busy}
            onPress={() => run(async () => {
              await requestEmailChange(password, trimmed);
              setSentTo(trimmed);
            })}
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  form: { gap: space.md },
  actions: { flexDirection: 'row', gap: space.sm },
});
