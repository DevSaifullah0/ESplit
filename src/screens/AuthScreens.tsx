import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ScreenProps } from '../navigation/types';
import { emailProblem, MIN_PASSWORD, MAX_NAME, signUpProblems } from '../domain/validation';
import { AuthFailureError, useAuth } from '../state/auth';
import { AgreeTerms, AuthEntry, AuthScaffold, CodeInput, InlineAction, PasswordChecks, SwitchLink } from '../ui/AuthKit';
import { Banner, Button, TextField } from '../ui/components';
import { easeOut, Reveal, useReducedMotion } from '../ui/Motion';
import { LogoMark } from '../ui/Logo';
import { useToast } from '../ui/Toast';
import { brand, fonts, radius, space, type, useColors } from '../theme';

const RESEND_SECONDS = 60;

/**
 * Runs one auth request at a time. The ref blocks a second tap (or a keyboard
 * submit) that lands before the busy state re-renders.
 */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const run = async (fn: () => Promise<void>, onFailure?: (e: unknown) => void) => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
      onFailure?.(e);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

/** Seconds left before another code can be requested (servers rate-limit emails). */
function useCooldown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) {
      return;
    }
    const t = setTimeout(() => setLeft(l => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return { left, start: () => setLeft(RESEND_SECONDS) };
}

function ExpiredNotice() {
  const { sessionExpired } = useAuth();
  return sessionExpired ? <Banner icon="alert" text="Your session has expired. Please sign in again." /> : null;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Light status bar while a dark brand screen is focused. */
export function useLightStatusBar() {
  useFocusEffect(
    useCallback(() => {
      const entry = StatusBar.pushStackEntry({ barStyle: 'light-content', animated: true });
      return () => StatusBar.popStackEntry(entry);
    }, []),
  );
}

export function WelcomeScreen({ navigation }: ScreenProps<'Welcome'>) {
  const c = useColors();
  const reduce = useReducedMotion();
  useLightStatusBar();
  // The light sheet lifts in under the brand copy, as if the app slides up to meet you.
  const sheet = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(sheet, { toValue: 1, duration: 560, delay: 160, easing: easeOut, useNativeDriver: true }).start();
  }, [sheet]);
  const lift = sheet.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : 80, 0] });
  return (
    <View style={[styles.flex, { backgroundColor: brand.deepEmerald }]}>
      <Svg style={StyleSheet.absoluteFill} accessible={false}>
        <Defs>
          <RadialGradient id="w" cx="0.85" cy="0.08" r="0.9">
            <Stop offset="0" stopColor={brand.mint} stopOpacity={0.22} />
            <Stop offset="1" stopColor={brand.mint} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="v" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#164A3C" />
            <Stop offset="1" stopColor={brand.midnight} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#v)" />
        <Rect width="100%" height="100%" fill="url(#w)" />
      </Svg>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.welcome}>
          <Reveal>
            <LogoMark size={64} tone="onDark" />
          </Reveal>
          <Reveal order={1} style={styles.welcomeCopy}>
            <Text style={[type.display, styles.welcomeName, { color: brand.softWhite }]} accessibilityRole="header">
              ESplit
            </Text>
            <Text style={[type.headline, { color: brand.champagne, fontFamily: fonts.medium }]}>Split Smart. Live Better.</Text>
          </Reveal>
          <Reveal order={2}>
            <Text style={[type.body, { color: '#C9D6CF' }]}>
              Split costs with friends and see who owes whom, even offline.
            </Text>
          </Reveal>
        </View>
      </SafeAreaView>
      <Animated.View style={{ opacity: sheet, transform: [{ translateY: lift }] }}>
        <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: c.background }]}>
          <ExpiredNotice />
          <Button label="Create account" onPress={() => navigation.navigate('SignUp')} />
          <Button label="I already have an account" kind="plain" onPress={() => navigation.navigate('SignIn')} />
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}

export function SignInScreen({ navigation }: ScreenProps<'SignIn'>) {
  const { signIn } = useAuth();
  useLightStatusBar();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const { busy, error, run } = useSubmit();
  const emailError = emailProblem(email);
  const passwordError = password ? null : 'Enter your password.';
  const submit = () => {
    setAttempted(true);
    setEmailTouched(true);
    if (emailError || passwordError) {
      return;
    }
    run(
      () => signIn(email, password),
      e => {
        if (e instanceof AuthFailureError && e.unverified) {
          navigation.navigate('Verify', { email: email.trim() });
        }
      },
    );
  };
  return (
    <AuthEntry
      mode="signIn"
      title="Welcome back"
      subtitle="Sign in to see your groups and balances."
      onBack={navigation.canGoBack() ? navigation.goBack : undefined}
      onSwitch={() => navigation.replace('SignUp')}
      notice={<ExpiredNotice />}
      error={error}>
      <TextField
        key="email"
        label="Email"
        icon="mail"
        placeholder="you@example.com"
        value={email}
        onChangeText={setEmail}
        onBlur={() => setEmailTouched(true)}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="next"
        error={emailTouched && email ? emailError : attempted ? emailError : null}
      />
      <View key="password">
        <TextField
          label="Password"
          icon="lock"
          value={password}
          onChangeText={setPassword}
          secureToggle
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
          error={attempted ? passwordError : null}
        />
        <InlineAction label="Forgot password?" onPress={() => navigation.navigate('Forgot')} />
      </View>
      <Button key="submit" label="Sign in" busy={busy} onPress={submit} />
    </AuthEntry>
  );
}

export function SignUpScreen({ navigation }: ScreenProps<'SignUp'>) {
  const { signUp } = useAuth();
  useLightStatusBar();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);
  const { busy, error, run } = useSubmit();
  const problems = signUpProblems({ name, email, password, confirm });
  const show = (k: keyof typeof problems) => ((attempted || touched[k]) ? problems[k] : null);
  const touch = (k: string) => () => setTouched(t => ({ ...t, [k]: true }));
  const submit = () => {
    setAttempted(true);
    if (Object.values(problems).some(Boolean) || !agreed) {
      return;
    }
    run(async () => {
      const { needsVerification } = await signUp(name, email, password);
      if (needsVerification) {
        navigation.navigate('Verify', { email: email.trim() });
      }
    });
  };
  return (
    <AuthEntry
      mode="signUp"
      title="Create your account"
      subtitle="Split shared costs with friends, exact to the last cent."
      onBack={navigation.canGoBack() ? navigation.goBack : undefined}
      onSwitch={() => navigation.replace('SignIn')}
      error={error}>
      <TextField
        key="name"
        label="Your name"
        icon="person"
        placeholder="How friends know you"
        value={name}
        onChangeText={setName}
        onBlur={touch('name')}
        autoComplete="name"
        textContentType="name"
        maxLength={MAX_NAME}
        helper="Shown to people in your groups."
        error={show('name')}
      />
      <TextField
        key="email"
        label="Email"
        icon="mail"
        placeholder="you@example.com"
        value={email}
        onChangeText={setEmail}
        onBlur={touch('email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        error={show('email')}
      />
      <TextField
        key="password"
        label="Password"
        icon="lock"
        value={password}
        onChangeText={setPassword}
        onBlur={touch('password')}
        secureToggle
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        error={show('password')}
      />
      <TextField
        key="confirm"
        label="Confirm password"
        icon="lock"
        value={confirm}
        onChangeText={setConfirm}
        onBlur={touch('confirm')}
        secureToggle
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        onSubmitEditing={submit}
        error={show('confirm')}
      />
      <PasswordChecks
        key="rules"
        rules={[
          { label: `At least ${MIN_PASSWORD} characters`, met: password.trim().length > 0 && password.length >= MIN_PASSWORD },
          { label: 'Passwords match', met: confirm.length > 0 && confirm === password },
        ]}
      />
      <AgreeTerms
        key="terms"
        agreed={agreed}
        onChange={setAgreed}
        error={attempted && !agreed ? 'Agree to the terms to create an account.' : null}
        onOpen={doc => navigation.navigate('Legal', { doc })}
      />
      <Button key="submit" label="Create account" busy={busy} onPress={submit} />
    </AuthEntry>
  );
}

export function VerifyScreen({ navigation, route }: ScreenProps<'Verify'>) {
  const { verifySignup, resendSignup } = useAuth();
  const { email } = route.params;
  const [code, setCode] = useState('');
  const [failedCode, setFailedCode] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);
  const cooldown = useCooldown();
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, run } = useSubmit();
  const verify = (value = code) => {
    if (value.length !== 6) {
      return;
    }
    run(
      () => verifySignup(email, value),
      () => {
        setFailedCode(value);
        setFailures(f => f + 1);
      },
    );
  };
  return (
    <AuthScaffold
      title="Check your email"
      badge="mail"
      subtitle={
        <>
          Enter the 6-digit code we sent to{' '}
          <Text style={{ fontFamily: fonts.semibold }}>{email}</Text>. Check your spam folder if it hasn't arrived.
        </>
      }
      onBack={navigation.canGoBack() ? navigation.goBack : undefined}
      error={error}
      notice={notice && !error ? <Banner icon="check" text={notice} /> : null}
      footer={
        <SwitchLink
          lead="Didn't get it?"
          action={cooldown.left > 0 ? `Send a new code in ${mmss(cooldown.left)}` : 'Send a new code'}
          onPress={() => {
            if (cooldown.left > 0 || busy) {
              return;
            }
            run(async () => {
              await resendSignup(email);
              cooldown.start();
              setNotice(`A new code is on its way to ${email}.`);
            });
          }}
        />
      }>
      <CodeInput
        key="code"
        label="Verification code"
        value={code}
        onChange={setCode}
        onComplete={verify}
        failures={failures}
        invalid={!!error && code === failedCode}
      />
      <Button key="submit" label="Verify" disabled={code.length !== 6} busy={busy} onPress={() => verify()} />
    </AuthScaffold>
  );
}

export function ForgotScreen({ navigation }: ScreenProps<'Forgot'>) {
  const { requestPasswordReset, verifyRecovery, setNewPassword, cancelRecovery } = useAuth();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [code, setCode] = useState('');
  const [failedCode, setFailedCode] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [failures, setFailures] = useState(0);
  const cooldown = useCooldown();
  const { busy, error, run, setError } = useSubmit();
  const emailError = emailProblem(email);
  // Leaving the screen (back button, swipe) after the code was accepted must
  // not leave a half-finished reset signed in on this phone.
  const recoveryOpen = useRef(false);
  const cancelRef = useRef(cancelRecovery);
  cancelRef.current = cancelRecovery;
  useEffect(
    () => () => {
      if (recoveryOpen.current) {
        cancelRef.current().catch(() => {});
      }
    },
    [],
  );
  const back = navigation.canGoBack() ? navigation.goBack : undefined;
  const send = () => {
    setEmailTouched(true);
    if (emailError || cooldown.left > 0) {
      return;
    }
    run(async () => {
      await requestPasswordReset(email);
      cooldown.start();
      setStep('code');
    });
  };
  if (step === 'email') {
    return (
      <AuthScaffold
        key="email"
        title="Reset your password"
        badge="lock"
        subtitle="Enter your account email and we'll send you a 6-digit reset code."
        onBack={back}
        error={error}
        footer={<SwitchLink lead="Remembered it?" action="Back to sign in" onPress={() => navigation.goBack()} />}>
        <TextField
          key="email"
          label="Email"
          icon="mail"
          placeholder="you@example.com"
          value={email}
          onChangeText={setEmail}
          onBlur={() => setEmailTouched(true)}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          onSubmitEditing={send}
          error={emailTouched && email ? emailError : null}
        />
        <Button
          key="submit"
          label={cooldown.left > 0 ? `Send again in ${mmss(cooldown.left)}` : 'Send reset code'}
          disabled={!!emailError || cooldown.left > 0}
          busy={busy}
          onPress={send}
        />
      </AuthScaffold>
    );
  }
  if (step === 'code') {
    const verify = (value = code) => {
      if (value.length !== 6) {
        return;
      }
      run(
        async () => {
          await verifyRecovery(email, value);
          recoveryOpen.current = true;
          setStep('password');
        },
        () => {
          setFailedCode(value);
          setFailures(f => f + 1);
        },
      );
    };
    return (
      <AuthScaffold
        key="code"
        title="Enter your code"
        badge="mail"
        // Deliberately doesn't say whether the account exists.
        subtitle={
          <>
            If an account exists for <Text style={{ fontFamily: fonts.semibold }}>{email.trim()}</Text>, a 6-digit code is on
            its way.
          </>
        }
        onBack={() => {
          setError(null);
          setCode('');
          setStep('email');
        }}
        error={error}>
        <CodeInput
          key="code"
          label="Reset code"
          value={code}
          onChange={setCode}
          onComplete={verify}
          failures={failures}
          invalid={!!error && code === failedCode}
        />
        <SwitchLink
          key="resend"
          lead="Didn't get it?"
          action={cooldown.left > 0 ? `Send a new code in ${mmss(cooldown.left)}` : 'Send a new code'}
          onPress={() => !busy && send()}
        />
        <Button key="submit" label="Continue" disabled={code.length !== 6} busy={busy} onPress={() => verify()} />
      </AuthScaffold>
    );
  }
  const longEnough = password.length >= MIN_PASSWORD;
  const matches = confirm.length > 0 && confirm === password;
  const save = () => {
    setConfirmTouched(true);
    if (!longEnough || !matches) {
      return;
    }
    run(async () => {
      // Cleared first: success opens the app, which unmounts this screen.
      recoveryOpen.current = false;
      try {
        await setNewPassword(password);
      } catch (e) {
        recoveryOpen.current = true;
        throw e;
      }
      toast('Password updated');
    });
  };
  return (
    <AuthScaffold
      key="password"
      title="Set a new password"
      badge="lock"
      subtitle="Choose a new password for your account. You'll stay signed in on this phone."
      onBack={() => {
        // The code already signed this phone in; leaving means ending that session.
        recoveryOpen.current = false;
        cancelRecovery().catch(() => {});
        setError(null);
        setCode('');
        setPassword('');
        setConfirm('');
        setConfirmTouched(false);
        setStep('email');
      }}
      error={error}>
      <TextField
        key="password"
        label="New password"
        icon="lock"
        value={password}
        onChangeText={setPassword}
        secureToggle
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        error={password && !longEnough ? `Use at least ${MIN_PASSWORD} characters.` : null}
      />
      <TextField
        key="confirm"
        label="Confirm new password"
        icon="lock"
        value={confirm}
        onChangeText={setConfirm}
        onBlur={() => setConfirmTouched(true)}
        secureToggle
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        onSubmitEditing={save}
        error={confirmTouched && confirm && !matches ? "Passwords don't match." : null}
      />
      <PasswordChecks
        key="rules"
        rules={[
          { label: `At least ${MIN_PASSWORD} characters`, met: longEnough },
          { label: 'Both passwords match', met: longEnough && matches },
        ]}
      />
      <Button key="submit" label="Set new password" disabled={!longEnough || !matches} busy={busy} onPress={save} />
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  welcome: { flex: 1, justifyContent: 'flex-end', padding: space['2xl'], paddingBottom: space['4xl'], gap: space['2xl'] },
  welcomeCopy: { gap: space.xs },
  welcomeName: { fontSize: 44, lineHeight: 50, letterSpacing: -1.4 },
  sheet: {
    borderTopLeftRadius: radius['2xl'],
    borderTopRightRadius: radius['2xl'],
    paddingHorizontal: space['2xl'],
    paddingTop: space['2xl'],
    paddingBottom: space.md,
    gap: space.sm,
    marginTop: -space.xl,
  },
});
