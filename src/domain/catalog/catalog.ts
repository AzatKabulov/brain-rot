/** Starter suggestions for tracked apps (PRODUCT_SPEC §5.2). Package IDs are Android identifiers. */

export type AppCategory = 'social' | 'video' | 'games';

export type CatalogApp = {
  name: string;
  category: AppCategory;
  packages: readonly string[];
};

export const APP_CATALOG: readonly CatalogApp[] = [
  { name: 'TikTok', category: 'video', packages: ['com.zhiliaoapp.musically', 'com.ss.android.ugc.trill'] },
  { name: 'Instagram', category: 'social', packages: ['com.instagram.android'] },
  { name: 'YouTube', category: 'video', packages: ['com.google.android.youtube'] },
  { name: 'Snapchat', category: 'social', packages: ['com.snapchat.android'] },
  { name: 'Facebook', category: 'social', packages: ['com.facebook.katana'] },
  { name: 'X', category: 'social', packages: ['com.twitter.android'] },
  { name: 'Reddit', category: 'social', packages: ['com.reddit.frontpage'] },
  { name: 'Threads', category: 'social', packages: ['com.instagram.barcelona'] },
  { name: 'Pinterest', category: 'social', packages: ['com.pinterest'] },
  { name: 'Twitch', category: 'video', packages: ['tv.twitch.android.app'] },
  { name: 'Netflix', category: 'video', packages: ['com.netflix.mediaclient'] },
  { name: 'Roblox', category: 'games', packages: ['com.roblox.client'] },
  { name: 'Clash Royale', category: 'games', packages: ['com.supercell.clashroyale'] },
  { name: 'Candy Crush Saga', category: 'games', packages: ['com.king.candycrushsaga'] },
  { name: 'Minecraft', category: 'games', packages: ['com.mojang.minecraftpe'] },
];

export const CATALOG_PACKAGES: ReadonlySet<string> = new Set(APP_CATALOG.flatMap((app) => app.packages));

/** Catalog entries whose package is installed, in catalog order. */
export function suggestInstalled(installed: ReadonlySet<string>): CatalogApp[] {
  return APP_CATALOG.filter((app) => app.packages.some((p) => installed.has(p)));
}

/**
 * A friendly name for a package: the name the user's phone gave it, else the starter catalog's name, else the last
 * part of the package id. Package ids themselves are never shown or sent anywhere.
 */
export function displayName(packageName: string, known?: ReadonlyMap<string, string>): string {
  const fromPhone = known?.get(packageName);
  if (fromPhone) return fromPhone;
  const fromCatalog = APP_CATALOG.find((app) => app.packages.includes(packageName));
  if (fromCatalog) return fromCatalog.name;
  const segment = packageName.split('.').pop() ?? packageName;
  return segment.charAt(0).toUpperCase() + segment.slice(1);
}
