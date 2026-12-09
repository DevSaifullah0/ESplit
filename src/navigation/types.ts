import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { Feature } from '../domain/entitlements';

export type CurrencyTarget = 'CreateGroup' | 'GroupSettings' | 'Settings';

export type RootStackParamList = {
  Onboarding: undefined;
  Welcome: undefined;
  SignIn: undefined;
  SignUp: undefined;
  Verify: { email: string };
  Forgot: undefined;
  Tabs: undefined;
  CreateGroup: { pickedCurrency?: string } | undefined;
  /** `code` when opened from an invite link. */
  JoinGroup: { code?: string } | undefined;
  Group: { groupId: string; name?: string };
  ExpenseForm: { groupId: string; expenseId?: string; draftId?: string };
  Expense: { groupId: string; expenseId: string };
  SettleUp: { groupId: string; from?: string; to?: string; amount?: string };
  Settlements: { groupId: string };
  Members: { groupId: string };
  /** Add people to a group from the phone's contacts. */
  Contacts: { groupId: string };
  GroupSettings: { groupId: string; pickedCurrency?: string };
  GroupInsights: { groupId: string };
  CurrencyPicker: { selected: string; returnTo: CurrencyTarget; groupId?: string };
  SyncQueue: undefined;
  /** Your photo, name, phone, email, password; opened from Settings. */
  Profile: undefined;
  Activity: undefined;
  /** What other people did in your groups, newest first; opened from Home's bell. */
  Notifications: undefined;
  /** Privacy Policy or Terms of Service; reachable signed in or out. */
  Legal: { doc: 'privacy' | 'terms' };
  Language: undefined;
  /** Choose a group before adding an expense or recording a payment. */
  PickGroup: { action: 'expense' | 'settle' };
  /** ESplit Premium plans. `feature` explains what was locked; `groupId` buys Group Premium for that group. */
  Paywall: { feature?: Feature; groupId?: string; plan?: 'individual' | 'group' } | undefined;
  /** Your plan, renewal, restore and manage. */
  Subscription: undefined;
};

export type TabParamList = {
  Home: undefined;
  Groups: undefined;
  /** Placeholder: the centre button opens PickGroup instead of a tab. */
  Add: undefined;
  Insights: undefined;
  Settings: { pickedCurrency?: string } | undefined;
};

export type ScreenProps<K extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, K>;
