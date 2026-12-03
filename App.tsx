import React, { useEffect, useMemo, useState } from 'react';
import { Platform, StatusBar, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DarkTheme, DefaultTheme, NavigationContainer, Theme, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator, NativeStackNavigationProp } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeBottomTabNavigator } from '@react-navigation/bottom-tabs/unstable';
import { readEnv } from './src/config/env';
import { initSupabase } from './src/data/supabase';
import { AuthProvider, useAuth } from './src/state/auth';
import { SyncProvider } from './src/state/sync';
import { FloatingTabBar } from './src/ui/TabBar';
import { haptic } from './src/ui/haptics';
import { Splash } from './src/ui/Splash';
import { ErrorBoundary } from './src/ui/ErrorBoundary';
import { ToastProvider } from './src/ui/Toast';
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
import { CurrencyPickerScreen, ProfileScreen, SyncQueueScreen } from './src/screens/ProfileScreens';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();
const NativeTab = createNativeBottomTabNavigator<TabParamList>();

const { env, problems } = readEnv();
if (env) {
  initSupabase(env);
}

const AddPlaceholder = () => null;

// iOS uses the system tab bar, which is Liquid Glass on iOS 26. Add sits in the
// separate glass circle (the system "search" slot) and opens a sheet instead of
// becoming a tab. Android keeps the custom floating bar.
function GlassTabs({ onAdd }: { onAdd: () => void }) {
  const c = useColors();
  return (
    <NativeTab.Navigator screenOptions={{ tabBarActiveTintColor: c.link, overrideScrollViewContentInsetAdjustmentBehavior: false }}>
      <NativeTab.Screen name="Home" component={HomeScreen} options={{ title: 'Home', tabBarIcon: { type: 'sfSymbol', name: 'house.fill' } }} />
      <NativeTab.Screen name="Groups" component={GroupsScreen} options={{ title: 'Groups', tabBarIcon: { type: 'sfSymbol', name: 'person.2.fill' } }} />
      <NativeTab.Screen name="Insights" component={InsightsScreen} options={{ title: 'Insights', tabBarIcon: { type: 'sfSymbol', name: 'chart.bar.fill' } }} />
      <NativeTab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Profile', tabBarIcon: { type: 'sfSymbol', name: 'person.crop.circle.fill' } }} />
      <NativeTab.Screen
        name="Add"
        component={AddPlaceholder}
        options={{ title: 'Add expense', tabBarLabel: 'Add', tabBarRole: 'search', tabBarSelectionEnabled: false, tabBarIcon: { type: 'sfSymbol', name: 'plus' } }}
        listeners={{
          tabPress: () => {
            haptic.tap();
            onAdd();
          },
        }}
      />
    </NativeTab.Navigator>
  );
}

function Tabs() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  if (Platform.OS === 'ios') {
    return <GlassTabs onAdd={() => nav.navigate('PickGroup', { action: 'expense' })} />;
  }
  return (
    <Tab.Navigator
      screenOptions={{ headerShown: false }}
      tabBar={props => <FloatingTabBar {...props} onAdd={() => nav.navigate('PickGroup', { action: 'expense' })} />}>
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Groups" component={GroupsScreen} />
      <Tab.Screen name="Add" component={AddPlaceholder} />
      <Tab.Screen name="Insights" component={InsightsScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const { ready, session } = useAuth();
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
      {started ? <Screens signedIn={!!session} /> : null}
      <Splash done={started} />
    </View>
  );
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
          <Stack.Screen name="GroupSettings" component={GroupSettingsScreen} options={{ title: 'Group settings' }} />
          <Stack.Screen name="SyncQueue" component={SyncQueueScreen} options={{ title: 'Waiting to sync' }} />
          <Stack.Screen name="Activity" component={ActivityScreen} options={{ title: 'Activity' }} />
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
              <ToastProvider>
                <NavigationContainer theme={navTheme}>
                  <RootNavigator />
                </NavigationContainer>
              </ToastProvider>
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
