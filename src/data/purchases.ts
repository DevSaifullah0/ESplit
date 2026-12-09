// App-store purchases through RevenueCat. Prices, currencies and taxes come from
// Google Play / the App Store for the buyer's country; nothing is converted or
// hard-coded here. Purchases are identified by the Supabase user id, which is how
// the server matches them to the account.
import { Linking, Platform } from 'react-native';
import Purchases, { PURCHASES_ERROR_CODE, type PurchasesError, type PurchasesPackage } from 'react-native-purchases';
import { revenueCatKeys } from '../config/env';
import { AppError } from '../domain/errors';
import type { BillingPeriod, PlanEntitlement } from '../domain/entitlements';

export type Plan = {
  /** Store product id, e.g. "esplit_individual:yearly". */
  id: string;
  entitlement: PlanEntitlement;
  period: BillingPeriod;
  /** Localized by the store, e.g. "Rs 850.00" or "€2,99". */
  price: string;
  /** The same price as a number in the store's currency (for comparing plans only). */
  amount: number;
  currencyCode: string;
  /** Store-computed monthly equivalent for yearly plans, when available. */
  pricePerMonth: string | null;
  /** Free-trial or intro text from the store, if the store offers one. */
  introPrice: string | null;
  pkg: PurchasesPackage;
};

let configuredFor: string | null = null;

function apiKey(): string {
  const k = revenueCatKeys();
  return Platform.OS === 'ios' ? k.ios : Platform.OS === 'android' ? k.android : '';
}

/** Whether store purchases can work in this build (a key is set for this platform). */
export const purchasesAvailable = () => apiKey() !== '';

/** Points RevenueCat at the signed-in account. Safe to call repeatedly. */
export async function identify(userId: string | null): Promise<void> {
  if (!purchasesAvailable()) {
    return;
  }
  if (configuredFor === null) {
    if (!userId) {
      return;
    }
    Purchases.configure({ apiKey: apiKey(), appUserID: userId });
    configuredFor = userId;
    return;
  }
  if (userId && userId !== configuredFor) {
    await Purchases.logIn(userId);
    configuredFor = userId;
  } else if (!userId) {
    // Signed out: forget the account on this device.
    await Purchases.logOut().catch(() => {});
    configuredFor = null;
  }
}

/** RevenueCat offering "default": $rc_monthly and $rc_annual (Individual), group_monthly (Group). */
function kindOf(pkg: PurchasesPackage): PlanEntitlement {
  return pkg.identifier === 'group_monthly' || /group/i.test(pkg.product.identifier) ? 'group' : 'individual';
}

function periodOf(pkg: PurchasesPackage): BillingPeriod | null {
  if (pkg.packageType === 'ANNUAL' || pkg.product.subscriptionPeriod === 'P1Y') {
    return 'yearly';
  }
  if (pkg.packageType === 'MONTHLY' || pkg.product.subscriptionPeriod === 'P1M') {
    return 'monthly';
  }
  return null;
}

/**
 * Whole-percent saving of a yearly plan over twelve monthly payments, computed
 * from the store's own prices in the same currency; null when it can't be
 * compared or there is no real saving. Never invented.
 */
export function yearlySaving(monthly: Plan | undefined, yearly: Plan | undefined): number | null {
  if (!monthly || !yearly || monthly.currencyCode !== yearly.currencyCode || monthly.amount <= 0) {
    return null;
  }
  const pct = Math.floor((1 - yearly.amount / (monthly.amount * 12)) * 100);
  return pct >= 1 ? pct : null;
}

/** The plans configured in RevenueCat's current offering, with store prices. */
export async function getPlans(): Promise<Plan[]> {
  if (!purchasesAvailable() || configuredFor === null) {
    throw new AppError('PURCHASES_UNAVAILABLE');
  }
  let offerings;
  try {
    offerings = await Purchases.getOfferings();
  } catch {
    throw new AppError('PURCHASES_UNAVAILABLE');
  }
  const plans: Plan[] = [];
  for (const pkg of offerings.current?.availablePackages ?? []) {
    const period = periodOf(pkg);
    if (!period) {
      continue;
    }
    const intro = pkg.product.introPrice;
    plans.push({
      id: pkg.product.identifier,
      entitlement: kindOf(pkg),
      period,
      price: pkg.product.priceString,
      amount: pkg.product.price,
      currencyCode: pkg.product.currencyCode,
      pricePerMonth: period === 'yearly' ? pkg.product.pricePerMonthString ?? null : null,
      introPrice: intro ? intro.priceString : null,
      pkg,
    });
  }
  return plans;
}

function purchaseError(e: unknown): AppError {
  const err = e as Partial<PurchasesError> | undefined;
  if (err?.userCancelled || err?.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
    return new AppError('PURCHASE_CANCELLED');
  }
  if (err?.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
    return new AppError('PURCHASE_PENDING');
  }
  if (err?.code === PURCHASES_ERROR_CODE.NETWORK_ERROR) {
    return new AppError('NETWORK');
  }
  if (err?.code === PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR || err?.code === PURCHASES_ERROR_CODE.STORE_PROBLEM_ERROR) {
    return new AppError('PURCHASES_UNAVAILABLE');
  }
  return new AppError('PURCHASE_FAILED');
}

/**
 * Starts the store purchase sheet. Resolves once the store reports success;
 * the caller then syncs with the server, which is what actually grants access.
 */
export async function buy(plan: Plan): Promise<void> {
  try {
    await Purchases.purchasePackage(plan.pkg);
  } catch (e) {
    throw purchaseError(e);
  }
}

/** Re-links this store account's purchases to the signed-in user. */
export async function restore(): Promise<void> {
  if (!purchasesAvailable() || configuredFor === null) {
    throw new AppError('PURCHASES_UNAVAILABLE');
  }
  try {
    await Purchases.restorePurchases();
  } catch (e) {
    throw purchaseError(e);
  }
}

/** Opens the store's own subscription management (cancel, change plan, payment method). */
export async function openManageSubscriptions(): Promise<void> {
  if (purchasesAvailable() && configuredFor !== null) {
    try {
      const info = await Purchases.getCustomerInfo();
      if (info.managementURL) {
        await Linking.openURL(info.managementURL);
        return;
      }
    } catch {
      // fall through to the store page
    }
  }
  await Linking.openURL(
    Platform.OS === 'ios'
      ? 'https://apps.apple.com/account/subscriptions'
      : 'https://play.google.com/store/account/subscriptions?package=com.esplit',
  );
}
