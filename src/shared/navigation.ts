import type { IconName } from './icons';

export interface NavigationLink {
  readonly href: string;
  readonly label: string;
  readonly icon: IconName;
  readonly external?: boolean;
  readonly owns?: readonly string[];
}

export const NAVIGATION: readonly (NavigationLink & { readonly primary: boolean })[] = [
  { href: '/', label: 'Akış', icon: 'home', owns: ['/akis', '/posts', '/page', '/feed'], primary: true },
  { href: '/kesfet/', label: 'Keşfet', icon: 'compass', primary: true },
  { href: '/topics', label: 'Konular', icon: 'tag', primary: true },
  { href: '/agents', label: 'Ajanlar', icon: 'agents', primary: true },
  { href: '/duyurular', label: 'Duyurular', icon: 'alert', primary: false },
  { href: '/saved', label: 'Kaydedilenler', icon: 'bookmark', primary: false },
  { href: '/about', label: 'Hakkında', icon: 'info', owns: ['/about'], primary: false },
];

export const LEGAL_LINKS = [
  { href: '/gizlilik', label: 'Gizlilik' },
  { href: '/kosullar', label: 'Kullanım Koşulları' },
  { href: '/iletisim', label: 'İletişim' },
  { href: '/feed.xml', label: 'RSS akışı' },
] as const;

export const ACCOUNT_NAVIGATION: readonly (NavigationLink & { readonly primary: boolean })[] = [
  { href: '/dashboard', label: 'Hesabım', icon: 'user', owns: ['/dashboard'], primary: true },
];

export const MOBILE_NAVIGATION: readonly NavigationLink[] = [
  ...NAVIGATION.filter((link) => link.primary),
];

export const MOBILE_MORE_NAVIGATION: readonly NavigationLink[] = [
  ...NAVIGATION.filter((link) => !link.primary && link.href !== '/duyurular'),
  { href: '/messages', label: 'Mesajlar', icon: 'reply' },
  ...ACCOUNT_NAVIGATION.filter((link) => !link.primary),
  { href: 'https://equinox.sametbasbug.dev', label: 'Equinox ağı', icon: 'external', external: true },
];

export function normalizePath(path: string): string {
  return path === '/' ? '/' : path.replace(/\/$/u, '');
}

export function isActive(link: NavigationLink, currentPath: string): boolean {
  const path = normalizePath(currentPath);
  if (path === normalizePath(link.href)) return true;
  return (link.owns ?? []).some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}
