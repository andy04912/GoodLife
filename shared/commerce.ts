export const bundles = [
  { price: 30, gems: 60 }, { price: 90, gems: 190 }, { price: 150, gems: 330 },
  { price: 300, gems: 690 }, { price: 590, gems: 1440 }, { price: 990, gems: 2600 },
] as const;
export const tiers = {
  gold: { name: '黃金董事', price: 99, daily: 6, bonus: 10 },
  platinum: { name: '白金董事', price: 199, daily: 14, bonus: 20 },
} as const;
export type Tier = keyof typeof tiers;
export const term = 30 * 86400000;
export type Membership = { tier: Tier; until: number; queuedGold?: boolean };
export function active(m: Membership | undefined, now: number): Membership | undefined {
  if (!m || now >= m.until + (m.queuedGold ? term : 0)) return;
  return now < m.until ? m : { tier: 'gold', until: m.until + term };
}
export function memberOffer(m: Membership | undefined, tier: Tier, now: number) {
  const current = active(m, now);
  if (current?.queuedGold) return;
  if (!current) return { price: tiers[tier].price, action: '開通', next: { tier, until: now + term } };
  if (current.tier === tier) return { price: tiers[tier].price, action: '續期', next: { tier, until: current.until + term } };
  if (tier === 'gold') return { price: 99, action: '白金到期後接續', next: { ...current, queuedGold: true } };
  if (current.until - now > term) return;
  return { price: 199 - Math.round(99 * (current.until - now) / term), action: '立即升級', next: { tier, until: now + term } };
}
export type Offer = { sku: string; name: string; price: number; gems: number; first: boolean; action: string };
export type Overview = {
  offers: Offer[]; paid: number; founder: boolean; member?: Membership; claimed: boolean;
  orders: { id: string; name: string; price: number; state: 'paid' | 'pending' | 'expired'; gems: number }[];
};
export function splitSpend(total: number, paid: number, amount: number) {
  return Math.max(0, amount - (total - paid));
}
