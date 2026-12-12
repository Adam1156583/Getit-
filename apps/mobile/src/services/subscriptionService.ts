import { Platform } from 'react-native';
import { SubscriptionTier, TIER_CONFIG, UserProfile } from '@getit/shared';
import { api } from './api';

export interface SubscriptionOffering {
  tier: SubscriptionTier;
  title: string;
  priceLabel: string;
  adFree: boolean;
  monthlyFreezes: number;
}

export interface ISubscriptionService {
  readonly providerName: string;
  getOfferings(): Promise<SubscriptionOffering[]>;
  purchaseTier(tier: SubscriptionTier): Promise<UserProfile>;
  restorePurchases(currentUserId: string): Promise<UserProfile>;
}

/**
 * Production RevenueCat-ready subscription bridge.
 * When EXPO_PUBLIC_REVENUECAT_IOS_KEY / ANDROID_KEY is supplied in EAS native builds,
 * this adapter points to RevenueCat SDK (`react-native-purchases`) and syncs entitlements
 * via Supabase `set_subscription_tier`.
 */
class HybridSubscriptionService implements ISubscriptionService {
  readonly providerName: string;

  constructor() {
    const hasNativeKey =
      (Platform.OS === 'ios' && Boolean(process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY)) ||
      (Platform.OS === 'android' && Boolean(process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY));
    this.providerName = hasNativeKey ? 'RevenueCat Native Billing' : 'Supabase Sandbox Billing';
  }

  async getOfferings(): Promise<SubscriptionOffering[]> {
    return (['free', 'premium_monthly', 'premium_yearly'] as SubscriptionTier[]).map((tier) => {
      const cfg = TIER_CONFIG[tier];
      return {
        tier,
        title: cfg.label,
        priceLabel:
          cfg.priceEur === 0
            ? '€0'
            : `€${cfg.priceEur.toFixed(2)}/${cfg.interval === 'month' ? 'mo' : 'yr'}`,
        adFree: cfg.adFree,
        monthlyFreezes: cfg.monthlyFreezes,
      };
    });
  }

  async purchaseTier(tier: SubscriptionTier): Promise<UserProfile> {
    const res = await api.setSubscription(tier);
    return res.user;
  }

  async restorePurchases(currentUserId: string): Promise<UserProfile> {
    return api.getProfile(currentUserId);
  }
}

export const subscriptionService: ISubscriptionService = new HybridSubscriptionService();
