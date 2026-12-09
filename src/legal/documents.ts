// ESplit's Privacy Policy and Terms of Service. This file is the single
// source: the app shows it (LegalScreen) and `npm run legal` writes the
// public pages in site/ (GitHub Pages). Update the effective date with any change.

export type LegalBlock = string | { list: string[] };
export type LegalSection = { heading: string; blocks: LegalBlock[] };
export type LegalDoc = { title: string; effective: string; intro: LegalBlock[]; sections: LegalSection[] };

export const SUPPORT_EMAIL = 'saifullahshaikh634@gmail.com';
const EFFECTIVE = '9 December 2026';

export const privacyPolicy: LegalDoc = {
  title: 'Privacy Policy',
  effective: EFFECTIVE,
  intro: [
    `ESplit is made by Saifullah Shaikh, an individual developer in Pakistan ("we", "us"). Questions about your data: ${SUPPORT_EMAIL}.`,
    'ESplit helps friends record shared expenses and see who owes whom. It does not move money, connect to bank accounts or show ads.',
  ],
  sections: [
    {
      heading: 'What we collect',
      blocks: [
        {
          list: [
            'Email address and password: to create your account and sign you in. Passwords are stored only as a secure hash.',
            'If you continue with Google: your name, email address and profile photo from your Google account. We never see your Google password.',
            'Name: shown to people in your groups.',
            'Profile photo (optional): shown only to people who share a group with you.',
            'Phone number (optional): lets friends who already have your number find you. It is never shown to other users.',
            'Groups, expenses, splits, payments and notes you enter: this is the service. Everyone in a group can see that group\'s entries.',
            'Group photos and receipt photos (optional): shown only to members of that group. ESplit asks for camera or photo access only when you choose to add one.',
            'A notification token: an ID from Google Firebase that lets us send notifications to your phone. It is removed when you sign out or delete your account.',
            'If you subscribe to ESplit Premium: your plan, its start, renewal and end dates, and the store you bought it in. Payment is handled by Google Play or the App Store; we never see your card or bank details.',
            'Premium screen events: when you open the Premium screen, start or finish a purchase, or reach a Premium limit, we record what happened with your account ID, so we can see whether Premium works for people. These records never include amounts, names or expense details, and are erased when you delete your account.',
          ],
        },
      ],
    },
    {
      heading: 'Your contacts',
      blocks: [
        'If you choose Add from contacts, ESplit reads the phone numbers in your address book on your phone, turns each one into a one-way fingerprint (SHA-256) and sends only those fingerprints to see which contacts already use ESplit. Names and numbers never leave your phone, and the fingerprints are not stored. You can say no and invite people with a code instead.',
      ],
    },
    {
      heading: 'Notifications',
      blocks: [
        'When someone adds an expense to one of your groups, or records a payment that involves you, we send a notification with the group name, who did it, the title and the amount. It is delivered through Google Firebase Cloud Messaging. You can turn each kind off in Settings → Notifications, or turn all of them off in your phone\'s settings.',
      ],
    },
    {
      heading: 'What we don\'t collect',
      blocks: ['No location, no advertising IDs, no third-party analytics or tracking tools, no payment card or bank details, and no crash reports.'],
    },
    {
      heading: 'Services we use',
      blocks: [
        {
          list: [
            'Supabase stores your account, group data and photos, on servers in Mumbai, India, and sends sign-in and verification emails.',
            'Google Sign-In, if you choose Continue with Google.',
            'Google Firebase Cloud Messaging delivers notifications.',
            'RevenueCat (USA) processes Premium subscriptions bought in Google Play or the App Store. It receives your ESplit account ID and the store\'s records of your purchases, and tells us your current plan.',
            'open.er-api.com provides exchange rates for the approximate conversions in the app. The app sends only a currency code, though like any web request it sees your IP address.',
            'Your email app, if you tap Contact support.',
          ],
        },
        'Because these services run outside Pakistan, your data is stored and processed in other countries. We do not sell your data or share it with advertisers.',
      ],
    },
    {
      heading: 'On your phone',
      blocks: [
        'ESplit keeps a copy of your groups and any entries waiting to sync, so it works offline. Signing out removes that copy, except entries still waiting to sync, which are kept so they aren\'t lost and sync the next time you sign in to the same account.',
      ],
    },
    {
      heading: 'How long we keep data',
      blocks: [
        'We keep your data while your account exists. Expenses and payments are a shared record: when someone edits or deletes an entry, the history is kept so the group can see what changed.',
        'A report you export (CSV or PDF) is stored privately behind a link that works for 10 minutes, and is deleted when you make your next report. Subscription records are kept as long as the law requires for billing.',
      ],
    },
    {
      heading: 'Deleting your account',
      blocks: [
        'Go to Settings → Profile → Delete account. You need a zero balance in every group first. Deleting your account:',
        {
          list: [
            'permanently removes your login, email address, phone number, profile photo and notification tokens;',
            'removes you from all your groups;',
            'keeps the expenses and payments you were part of, shown under "Deleted user", so other members\' balances stay correct.',
          ],
        },
        `You can also email ${SUPPORT_EMAIL} to ask for deletion or a copy of your data. We reply within 30 days.`,
      ],
    },
    {
      heading: 'Your rights',
      blocks: [
        'You can see, correct, export or delete your personal data. Change your name, phone, photo, email and password in Profile at any time; for anything else, email us. Depending on where you live, you may also complain to your data protection authority.',
      ],
    },
    {
      heading: 'Children',
      blocks: ['ESplit is not for children under 13, and we don\'t knowingly collect their data. If you believe a child has an account, email us and we will delete it.'],
    },
    {
      heading: 'Security',
      blocks: [
        'Data travels over encrypted connections (HTTPS), and database rules let people see only the groups they belong to. No system is perfectly secure, so please use a strong, unique password.',
      ],
    },
    {
      heading: 'Changes',
      blocks: ['If we change this policy we will update the effective date, and tell you in the app if the change is significant.'],
    },
  ],
};

export const termsOfService: LegalDoc = {
  title: 'Terms of Service',
  effective: EFFECTIVE,
  intro: [
    `ESplit is provided by Saifullah Shaikh, an individual developer in Pakistan ("we", "us"). Contact: ${SUPPORT_EMAIL}.`,
    'By creating an ESplit account you agree to these terms and to our Privacy Policy.',
  ],
  sections: [
    {
      heading: '1. What ESplit does',
      blocks: [
        'ESplit is a record-keeping tool for shared expenses. It works out who owes whom from the entries you and your group enter.',
        'ESplit never moves money. Recording a payment only notes that it happened outside the app. We are not a bank, payment service or financial adviser, and we are not a party to any debt between users.',
      ],
    },
    {
      heading: '2. Your account',
      blocks: [
        {
          list: [
            'You must be at least 13 years old, or older if the law where you live requires it.',
            'Use a real email address and keep your password (or your Google account) secure. You are responsible for what happens on your account.',
            'One person per account.',
          ],
        },
      ],
    },
    {
      heading: '3. Groups and shared records',
      blocks: [
        {
          list: [
            'Anyone in a group can add, edit and delete its expenses and payments, and everyone in it can see them. Only invite people you trust.',
            'Edits and deletions are kept in the group\'s history.',
            'Amounts are only as accurate as what members enter. Check entries before settling up. Currency conversions are estimates, for reference only.',
            'Group admins can change a group\'s name, photo and currency. Changing the currency relabels every amount in the group; it does not convert them at an exchange rate.',
          ],
        },
      ],
    },
    {
      heading: '4. Acceptable use',
      blocks: [
        'Don\'t use ESplit to break the law, harass people, add other people\'s personal data without good reason, access groups or accounts that aren\'t yours, overload the service or reverse-engineer it. We may suspend or close accounts that do.',
      ],
    },
    {
      heading: '5. Your content',
      blocks: ['You own what you enter. You let us store, process and show it to your group members only as needed to run ESplit.'],
    },
    {
      heading: '6. Price and ESplit Premium',
      blocks: [
        'ESplit is free to use. Creating and editing expenses, splitting, balances, settling up, groups and light and dark mode are never charged for.',
        'ESplit Premium is optional. Individual Premium adds features to your own account in every group. Group Premium is paid by one admin of a group and adds group features for everyone in that group while it is active and the admin is still a member; it does not give anyone Individual Premium.',
        {
          list: [
            'The price, currency and billing period are shown before you buy, as set by Google Play or the App Store for your country.',
            'Subscriptions are billed by Google Play or the App Store and renew automatically until you cancel. Cancel at least 24 hours before renewal in your store account; you keep Premium until the end of the period you paid for.',
            'Refunds are handled by the store under its own refund policy. A refunded subscription ends straight away.',
            'On the free plan, a group\'s expense list shows recent months only. Older expenses are not deleted and always count in balances; Premium shows them again.',
            'When Premium ends, your account returns to the free plan. Nothing you entered is deleted.',
          ],
        },
      ],
    },
    {
      heading: '7. Ending your account',
      blocks: [
        'You can delete your account at any time in Settings → Profile → Delete account, once your balances are zero. Entries you shared stay in the group under "Deleted user", as the Privacy Policy explains.',
      ],
    },
    {
      heading: '8. No warranty',
      blocks: [
        'We work to keep ESplit accurate and available, but it is provided "as is", without warranties. To the extent the law allows, we are not liable for disputes between users, losses caused by incorrect entries, or indirect losses.',
      ],
    },
    {
      heading: '9. Changes',
      blocks: [
        'We may update these terms. If a change is significant we will tell you in the app before it takes effect. Using ESplit after that means you accept the new terms.',
      ],
    },
    {
      heading: '10. Law',
      blocks: ['These terms are governed by the laws of Pakistan, and disputes are for the courts of Pakistan, unless the law where you live gives you the right to bring them there.'],
    },
    {
      heading: '11. Contact',
      blocks: [SUPPORT_EMAIL],
    },
  ],
};
