import React, { useEffect, useMemo, useState } from 'react';
import { Platform, StatusBar, View } from 'react-native';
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
import { SyncProvider } from './src/state/sync';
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
import { GroupScreen } from './src/screens/GroupScreen';
import { ExpenseFormScreen } from './src/screens/ExpenseFormScreen';
import { ExpenseScreen } from './src/screens/ExpenseScreen';
import { SettlementsScreen, SettleUpScreen } from './src/screens/SettleScreens';
import { GroupSettingsScreen, MembersScreen } from './src/screens/MembersScreens';
import { ActivityScreen } from './src/screens/ActivityScreen';
import { LegalScreen } from './src/screens/LegalScreen';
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

// iOS uses the system tab bar, which is Liquid Glass on iOS 26. The middle
// tab is Add: it opens the expense sheet and never becomes the selected tab.
// Android keeps the custom floating bar.
function GlassTabs({ onAdd }: { onAdd: () => void }) {
  const c = useColors();
  return (
    <NativeTab.Navigator screenOptions={{ tabBarActiveTintColor: c.link, overrideScrollViewContentInsetAdjustmentBehavior: false }}>
      <NativeTab.Screen name="Home" component={HomeScreen} options={{ title: 'Home', tabBarIcon: { type: 'sfSymbol', name: 'house.fill' } }} />
      <NativeTab.Screen name="Groups" component={GroupsScreen} options={{ title: 'Groups', tabBarIcon: { type: 'sfSymbol', name: 'person.2.fill' } }} />
      <NativeTab.Screen
        name="Add"
        component={AddPlaceholder}
        options={{ title: 'Add expense', tabBarLabel: 'Add', tabBarSelectionEnabled: false, tabBarIcon: { type: 'sfSymbol', name: 'plus.circle.fill' } }}
        listeners={{
          tabPress: () => {
            haptic.tap();
            onAdd();
          },
        }}
      />
      <NativeTab.Screen name="Insights" component={InsightsScreen} options={{ title: 'Insights', tabBarIcon: { type: 'sfSymbol', name: 'chart.bar.fill' } }} />
      <NativeTab.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings', tabBarIcon: { type: 'sfSymbol', name: 'gearshape.fill' } }} />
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
      screenOptions={{ headerShown: false }}
      tabBar={props => <FloatingTabBar {...props} onAdd={() => start('expense')} />}>
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Groups" component={GroupsScreen} />
      <Tab.Screen name="Add" component={AddPlaceholder} />
      <Tab.Screen name="Insights" component={InsightsScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const { ready, session, recovering } = useAuth();
  const c = useColors();
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  useEffect(() => {
    loadOnboarded()
      .catch(() => false)
      .finally(() => setPrefsLoaded(true));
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
      <Splash done={started} />
    </View>
  );
}

const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Opens the expense behind a tapped notification once the app can show it. */
function openExpense(t: PushTarget, tries = 0) {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Expense', t);
  } else if (tries < 50) {
    setTimeout(() => openExpense(t, tries + 1), 100);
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
    <Stack.Navigator screenOptions={screenOptions} initialRouteName={signedIn ? 'Tabs' : isOnboarded() ? 'Welcome' : 'Onboarding'}>
      {!signedIn ? (
        <>
          <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ headerShown: false }} />
          <Stack.Screen name="Welcome" component={WelcomeScreen} options={{ headerShown: false }} />
          <Stack.Screen name="SignIn" component={SignInScreen} options={{ title: 'Sign in', headerShown: false }} />
          <Stack.Screen name="SignUp" component={SignUpScreen} options={{ title: 'Create account', headerShown: false }} />
          <Stack.Screen name="Verify" component={VerifyScreen} options={{ title: 'Verify email', headerShown: false }} />
          <Stack.Screen name="Forgot" component={ForgotScreen} options={{ title: 'Reset password', headerShown: false }} />
        </>
      ) : (
        <>
          <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
          <Stack.Screen name="Group" component={GroupScreen} options={({ route }) => ({ title: route.params.name ?? 'Group' })} />
          <Stack.Screen name="Expense" component={ExpenseScreen} options={{ title: 'Expense' }} />
          <Stack.Screen name="Settlements" component={SettlementsScreen} options={{ title: 'Settlements' }} />
          <Stack.Screen name="Members" component={MembersScreen} options={{ title: 'Members' }} />
          <Stack.Screen name="Contacts" component={ContactsScreen} options={{ title: 'Add from contacts' }} />
          <Stack.Screen name="GroupSettings" component={GroupSettingsScreen} options={{ title: 'Group settings' }} />
          <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profile' }} />
          <Stack.Screen name="SyncQueue" component={SyncQueueScreen} options={{ title: 'Waiting to sync' }} />
          <Stack.Screen name="Activity" component={ActivityScreen} options={{ title: 'Activity' }} />
          <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notifications' }} />
          <Stack.Group screenOptions={{ presentation: 'modal' }}>
            <Stack.Screen name="CreateGroup" component={CreateGroupScreen} options={{ title: 'New group' }} />
            <Stack.Screen name="JoinGroup" component={JoinGroupScreen} options={{ title: 'Join a group' }} />
            <Stack.Screen
              name="PickGroup"
              component={PickGroupScreen}
              options={({ route }) => ({ title: route.params.action === 'expense' ? 'Add expense' : 'Settle up' })}
            />
            <Stack.Screen
              name="ExpenseForm"
              component={ExpenseFormScreen}
              options={({ route }) => ({ title: route.params.expenseId ? 'Edit expense' : 'Add expense' })}
            />
            <Stack.Screen name="SettleUp" component={SettleUpScreen} options={{ title: 'Record a payment' }} />
            <Stack.Screen name="CurrencyPicker" component={CurrencyPickerScreen} options={{ title: 'Currency' }} />
          </Stack.Group>
        </>
      )}
      <Stack.Screen
        name="Legal"
        component={LegalScreen}
        options={({ route }) => ({ title: route.params.doc === 'privacy' ? 'Privacy Policy' : 'Terms of Service' })}
      />
    </Stack.Navigator>
  );
}

function Themed() {
  const { scheme, colors: c } = useTheme();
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
          <AuthProvider>
            <SyncProvider>
              <FxProvider>
                <ToastProvider>
                  <NavigationContainer ref={navigationRef} theme={navTheme}>
                    <RootNavigator />
                  </NavigationContainer>
                </ToastProvider>
              </FxProvider>
            </SyncProvider>
          </AuthProvider>
        </ErrorBoundary>
      )}
    </>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {env ? (
          <ThemeProvider>
            <Themed />
          </ThemeProvider>
        ) : (
          <Themed />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
