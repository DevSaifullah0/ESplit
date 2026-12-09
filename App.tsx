import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, StatusBar, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createNavigationContainerRef, DarkTheme, DefaultTheme, NavigationContainer, Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeBottomTabNavigator } from '@react-navigation/bottom-tabs/unstable';
import { readEnv } from './src/config/env';
import { initSupabase } from './src/data/supabase';
import { AuthProvider, useAuth } from './src/state/auth';
import { FxProvider } from './src/state/fx';
import { useStartAction } from './src/state/startAction';
import { invalidate } from './src/state/invalidate';
import { usePushNotifications, type PushTarget } from './src/state/push';
import { inviteCodeFromUrl } from './src/domain/invite';
import { PremiumProvider } from './src/state/premium';
import { PaywallScreen } from './src/screens/PaywallScreen';
import { SubscriptionScreen } from './src/screens/SubscriptionScreen';
import { SyncProvider } from './src/state/sync';
import { Backdrop } from './src/ui/components';
import { DialogHost } from './src/ui/Dialog';
import { LanguageProvider, languageOf, t, useDirection, useLanguage } from './src/i18n';
import { FloatingTabBar } from './src/ui/TabBar';
import { haptic } from './src/ui/haptics';
import { Splash } from './src/ui/Splash';
import { ErrorBoundary } from './src/ui/ErrorBoundary';
import { ToastProvider, useToast } from './src/ui/Toast';
import { isOnboarded, loadOnboarded, markOnboarded } from './src/state/prefs';
import { fonts, ThemeProvider, useColors, useTheme } from './src/theme';
import type { RootStackParamList, TabParamList } from './src/navigation/types';
import { SetupScreen } from './src/screens/SetupScreen';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { ForgotScreen, SignInScreen, SignUpScreen, VerifyScreen, WelcomeScreen } from './src/screens/AuthScreens';
import { CreateGroupScreen, GroupsScreen, JoinGroupScreen, PickGroupScreen } from './src/screens/GroupsScreens';
import { HomeScreen } from './src/screens/HomeScreen';
import { InsightsScreen } from './src/screens/InsightsScreen';
import { GroupInsightsScreen } from './src/screens/GroupInsightsScreen';
import { GroupScreen } from './src/screens/GroupScreen';
import { ExpenseFormScreen } from './src/screens/ExpenseFormScreen';
import { ExpenseScreen } from './src/screens/ExpenseScreen';
import { SettlementsScreen, SettleUpScreen } from './src/screens/SettleScreens';
import { GroupSettingsScreen, MembersScreen } from './src/screens/MembersScreens';
import { ActivityScreen } from './src/screens/ActivityScreen';
import { LegalScreen } from './src/screens/LegalScreen';
import { LanguageScreen } from './src/screens/LanguageScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { ContactsScreen } from './src/screens/ContactsScreen';
import { CurrencyPickerScreen, ProfileScreen, SettingsScreen, SyncQueueScreen } from './src/screens/ProfileScreens';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();
const NativeTab = createNativeBottomTabNavigator<TabParamList>();

const { env, problems } = readEnv();
if (env) {
  initSupabase(env);
}

const AddPlaceholder = () => null;

// Every screen sits on the shared backdrop (cream into mint in light mode).
const backdrop = ({ children }: { children: React.ReactNode }) => <Backdrop>{children}</Backdrop>;

// iOS uses the system tab bar, which is Liquid Glass on iOS 26. The middle
// tab is Add: it opens the expense sheet and never becomes the selected tab.
// Android keeps the custom floating bar.
function GlassTabs({ onAdd }: { onAdd: () => void }) {
  const c = useColors();
  // The system tab bar keeps the app's native left-to-right layout, so right-to-left
  // languages list the tabs backwards: Home ends up on the right, as it should.
  const rtl = useDirection() === 'rtl';
  const screens = [
    <NativeTab.Screen key="Home" name="Home" component={HomeScreen} options={{ title: t('Home'), tabBarIcon: { type: 'sfSymbol', name: 'house.fill' } }} />,
    <NativeTab.Screen key="Groups" name="Groups" component={GroupsScreen} options={{ title: t('Groups'), tabBarIcon: { type: 'sfSymbol', name: 'person.2.fill' } }} />,
    <NativeTab.Screen
      key="Add"
      name="Add"
      component={AddPlaceholder}
      options={{ title: t('Add expense'), tabBarLabel: t('Add'), tabBarSelectionEnabled: false, tabBarIcon: { type: 'sfSymbol', name: 'plus.circle.fill' } }}
      listeners={{
        tabPress: () => {
          haptic.tap();
          onAdd();
        },
      }}
    />,
    <NativeTab.Screen key="Insights" name="Insights" component={InsightsScreen} options={{ title: t('Insights'), tabBarIcon: { type: 'sfSymbol', name: 'chart.bar.fill' } }} />,
    <NativeTab.Screen key="Settings" name="Settings" component={SettingsScreen} options={{ title: t('Settings'), tabBarIcon: { type: 'sfSymbol', name: 'gearshape.fill' } }} />,
  ];
  return (
    <NativeTab.Navigator initialRouteName="Home" screenLayout={backdrop} screenOptions={{ tabBarActiveTintColor: c.link, overrideScrollViewContentInsetAdjustmentBehavior: false }}>
      {rtl ? screens.reverse() : screens}
    </NativeTab.Navigator>
  );
}

function Tabs() {
  const start = useStartAction();
  if (Platform.OS === 'ios') {
    return <GlassTabs onAdd={() => start('expense')} />;
  }
  return (
    <Tab.Navigator
      screenLayout={backdrop}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: 'transparent' } }}
      tabBar={props => <FloatingTabBar {...props} onAdd={() => start('expense')} />}>
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Groups" component={GroupsScreen} />
      <Tab.Screen name="Add" component={AddPlaceholder} />
      <Tab.Screen name="Insights" component={InsightsScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

// True once the app has started. Changing language remounts the navigator;
// that must not replay the splash or wait on the prefs again.
let launched = false;

function RootNavigator() {
  const { ready, session, recovering } = useAuth();
  const c = useColors();
  const [firstMount] = useState(!launched);
  const [prefsLoaded, setPrefsLoaded] = useState(launched);
  useEffect(() => {
    if (launched) {
      return;
    }
    loadOnboarded()
      .catch(() => false)
      .finally(() => {
        launched = true;
        setPrefsLoaded(true);
      });
  }, []);
  useEffect(() => {
    // Anyone who has signed in has met the product; don't replay the intro after sign-out.
    if (prefsLoaded && session && !isOnboarded()) {
      markOnboarded().catch(() => {});
    }
  }, [prefsLoaded, session]);
  const started = ready && prefsLoaded;
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {started ? <Screens signedIn={!!session && !recovering} /> : null}
      {started && session && !recovering ? <PushNotifications /> : null}
      <InviteLinks signedIn={!!(started && session && !recovering)} />
      {firstMount ? <Splash done={started} /> : null}
    </View>
  );
}

const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Opens the expense (or, for a payment, the group) behind a tapped notification once the app can show it. */
function openExpense(t: PushTarget, tries = 0) {
  if (navigationRef.isReady()) {
    if (t.expenseId) {
      navigationRef.navigate('Expense', { groupId: t.groupId, expenseId: t.expenseId });
    } else {
      navigationRef.navigate('Group', { groupId: t.groupId });
    }
  } else if (tries < 50) {
    setTimeout(() => openExpense(t, tries + 1), 100);
  }
}

// An invite link that arrived before the person signed in waits here.
let pendingInvite: string | null = null;
const signedInRef = { current: false };

/** Opens Join with the code from an invite link, now or once signed in. */
function InviteLinks({ signedIn }: { signedIn: boolean }) {
  useEffect(() => {
    const take = (url: string | null) => {
      const code = url ? inviteCodeFromUrl(url) : null;
      if (code) {
        pendingInvite = code;
      }
    };
    Linking.getInitialURL().then(
      u => {
        take(u ?? null);
        flushInvite(signedInRef.current);
      },
      () => {},
    );
    const sub = Linking.addEventListener('url', e => {
      take(e.url);
      flushInvite(signedInRef.current);
    });
    return () => sub.remove();
  }, []);
  signedInRef.current = signedIn;
  useEffect(() => flushInvite(signedIn), [signedIn]);
  return null;
}

function flushInvite(signedIn: boolean, tries = 0) {
  if (!signedIn || !pendingInvite) {
    return;
  }
  if (navigationRef.isReady()) {
    const code = pendingInvite;
    pendingInvite = null;
    navigationRef.navigate('JoinGroup', { code });
  } else if (tries < 50) {
    setTimeout(() => flushInvite(signedInRef.current, tries + 1), 100);
  }
}

function PushNotifications() {
  const { userId } = useAuth();
  const toast = useToast();
  usePushNotifications(userId, openExpense, text => {
    toast(text);
    // So Home's bell counts it straight away.
    invalidate('activity');
  });
  return null;
}

function Screens({ signedIn }: { signedIn: boolean }) {
  const c = useColors();
  const screenOptions = {
    headerStyle: { backgroundColor: c.background },
    headerTintColor: c.link,
    headerTitleStyle: { color: c.textPrimary, fontFamily: fonts.semibold },
    headerBackButtonDisplayMode: 'minimal' as const,
    headerShadowVisible: false,
    contentStyle: { backgroundColor: c.background },
  };
  return (
    <Stack.Navigator screenLayout={backdrop} screenOptions={screenOptions} initialRouteName={signedIn ? 'Tabs' : isOnboarded() ? 'Welcome' : 'Onboarding'}>
      {!signedIn ? (
        <>
          {/* Listed only until it has been seen: after sign-out the stack opens its first screen, which must be Welcome. */}
          {!isOnboarded() && <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ headerShown: false }} />}
          <Stack.Screen name="Welcome" component={WelcomeScreen} options={{ headerShown: false }} />
          <Stack.Screen name="SignIn" component={SignInScreen} options={{ title: t('Sign in'), headerShown: false }} />
          <Stack.Screen name="SignUp" component={SignUpScreen} options={{ title: t('Create account'), headerShown: false }} />
          <Stack.Screen name="Verify" component={VerifyScreen} options={{ title: t('Verify email'), headerShown: false }} />
          <Stack.Screen name="Forgot" component={ForgotScreen} options={{ title: t('Reset password'), headerShown: false }} />
        </>
      ) : (
        <>
          <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
          <Stack.Screen name="Group" component={GroupScreen} options={({ route }) => ({ title: route.params.name ?? t('Group') })} />
          <Stack.Screen name="Expense" component={ExpenseScreen} options={{ title: t('Expense') }} />
          <Stack.Screen name="Settlements" component={SettlementsScreen} options={{ title: t('Settlements') }} />
          <Stack.Screen name="Members" component={MembersScreen} options={{ title: t('Members') }} />
          <Stack.Screen name="Contacts" component={ContactsScreen} options={{ title: t('Add from contacts') }} />
          <Stack.Screen name="GroupSettings" component={GroupSettingsScreen} options={{ title: t('Group settings') }} />
          <Stack.Screen name="GroupInsights" component={GroupInsightsScreen} options={{ title: t('Group insights') }} />
          <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: t('Profile') }} />
          <Stack.Screen name="SyncQueue" component={SyncQueueScreen} options={{ title: t('Waiting to sync') }} />
          <Stack.Screen name="Activity" component={ActivityScreen} options={{ title: t('Activity') }} />
          <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: t('Notifications') }} />
          <Stack.Screen name="Language" component={LanguageScreen} options={{ title: t('Language') }} />
          <Stack.Screen name="Paywall" component={PaywallScreen} options={{ title: t('ESplit Premium'), presentation: 'modal' }} />
          <Stack.Screen name="Subscription" component={SubscriptionScreen} options={{ title: t('Premium') }} />
          <Stack.Group screenOptions={{ presentation: 'modal' }}>
            <Stack.Screen name="CreateGroup" component={CreateGroupScreen} options={{ title: t('New group') }} />
            <Stack.Screen name="JoinGroup" component={JoinGroupScreen} options={{ title: t('Join a group') }} />
            <Stack.Screen
              name="PickGroup"
              component={PickGroupScreen}
              options={({ route }) => ({ title: route.params.action === 'expense' ? t('Add expense') : t('Settle up') })}
            />
            <Stack.Screen
              name="ExpenseForm"
              component={ExpenseFormScreen}
              options={({ route }) => ({ title: route.params.expenseId ? t('Edit expense') : t('Add expense') })}
            />
            <Stack.Screen name="SettleUp" component={SettleUpScreen} options={{ title: t('Record a payment') }} />
            <Stack.Screen name="CurrencyPicker" component={CurrencyPickerScreen} options={{ title: t('Currency') }} />
          </Stack.Group>
        </>
      )}
      <Stack.Screen
        name="Legal"
        component={LegalScreen}
        options={({ route }) => ({ title: route.params.doc === 'privacy' ? t('Privacy Policy') : t('Terms of Service') })}
      />
    </Stack.Navigator>
  );
}

function Themed() {
  const { scheme, colors: c } = useTheme();
  // A new language redraws every screen; the navigation state carries over so
  // you stay where you were.
  const { language } = useLanguage();
  const navState = useRef<React.ComponentProps<typeof NavigationContainer>['initialState']>(undefined);
  const navTheme = useMemo<Theme>(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: c.link, background: c.background, card: c.surface, text: c.textPrimary, border: c.border },
    };
  }, [scheme, c]);

  return (
    <>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      {!env ? (
        <SetupScreen problems={problems} />
      ) : (
        <ErrorBoundary>
          {/* Right-to-left languages flip here, at once. Modals set their own: they render outside this view. */}
          <View style={languageOf(language).rtl ? root.rtl : root.ltr}>
            <AuthProvider>
              <SyncProvider>
                <PremiumProvider>
                <FxProvider>
                  <ToastProvider>
                    <NavigationContainer
                      key={language}
                      direction={languageOf(language).rtl ? 'rtl' : 'ltr'}
                      ref={navigationRef}
                      theme={navTheme}
                      initialState={navState.current}
                      onStateChange={st => (navState.current = st)}>
                      <RootNavigator />
                    </NavigationContainer>
                    <DialogHost />
                  </ToastProvider>
                </FxProvider>
                </PremiumProvider>
              </SyncProvider>
            </AuthProvider>
          </View>
        </ErrorBoundary>
      )}
    </>
  );
}

const root = StyleSheet.create({ ltr: { flex: 1, direction: 'ltr' }, rtl: { flex: 1, direction: 'rtl' } });

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {env ? (
          <ThemeProvider>
            <LanguageProvider>
              <Themed />
            </LanguageProvider>
          </ThemeProvider>
        ) : (
          <Themed />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
