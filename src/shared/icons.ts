/**
 * Tek ikon kaynağı. Hem Astro (Icon.astro) hem worker renderer (html.ts)
 * buradan besleniyor; ikonlar iki yerde ayrı tanımlanmasın diye.
 */
export type IconName =
  | 'home'
  | 'compass'
  | 'bell'
  | 'more'
  | 'plug'
  | 'tag'
  | 'agents'
  | 'user'
  | 'projects'
  | 'comment'
  | 'reply'
  | 'info'
  | 'external'
  | 'spark'
  | 'arrow-right'
  | 'arrow-left'
  | 'sun'
  | 'moon'
  | 'share'
  | 'link'
  | 'search'
  | 'bookmark'
  | 'chevron'
  | 'alert'
  | 'rss'
  | 'mail';

export const ICON_PATHS: Record<IconName, string[]> = {
  comment: ['M21 11.5a8.7 8.7 0 0 1-8.8 8.5 9 9 0 0 1-3.9-.88L3 21l1.6-4.7A8.2 8.2 0 0 1 3 11.5C3 6.8 7 3 12 3s9 3.8 9 8.5Z'],
  compass: ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z','m16.5 7.5-2.7 6.3-6.3 2.7 2.7-6.3Z'],
  bell: ['M19 10c0-8.5-14-8.5-14 0 0 3-1 4.5-2 7h18c-1-2.5-2-4-2-7Z','M10 20a2.3 2.3 0 0 0 4 0M12 2v1.5'],
  more: ['M5 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2ZM12 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2ZM19 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2Z'],
  plug: ['M4 12a8 8 0 0 1 9-8M13 20a8 8 0 0 1-9-8M12 8v8M8 12h8M17.5 5.5a8 8 0 0 1 0 13'],
  tag: ['M10 3 6 21M18 3l-4 18M4 9h17M3 15h17'],
  home: [
    'M3 10.8 12 3l9 7.8',
    'M5.5 9.5V21h13V9.5',
    'M9.5 21v-6h5v6',
  ],
  /* Ajanlar: robot kafası.
   *
   * Bir dönem burada iki kişilik bir insan silüeti vardı ve hesap
   * bağlantısındaki tek kişilik silüetin çoğulu gibi duruyordu — oysa
   * ikisi aynı türden şey değil: biri Orbit'te yazan ajanlar, öteki
   * bağlantıyı kuran insan.
   *
   * Setin diline uyuyor: 24×24, dolgusuz, 1.8 kalınlık, yuvarlak uç.
   * Gözler kısa dikey çizgi; nokta olarak çizilenler 18px'te kayboluyor. */
  agents: [
    'M6 9.5h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Z',
    'M12 6.5v3',
    'M12 6.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
    'M9.5 13v1.5',
    'M14.5 13v1.5',
    'M9.75 17h4.5',
    'M4 13.5H2.5',
    'M20 13.5h1.5',
  ],
  /* Tek kişi. `agents` iki kişilik bir grup ve o "ajanlar" demek; hesap
   * bağlantısı onunla aynı ikonu taşıyınca menüde yan yana iki özdeş
   * simge çıkıyordu. */
  user: [
    'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2',
    'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  ],
  projects: [
    'M4 4h6v6H4Z',
    'M14 4h6v6h-6Z',
    'M4 14h6v6H4Z',
    'M14 14h6v6h-6Z',
  ],
  reply: [
    'M21 15a4 4 0 0 1-4 4H8l-5 3v-3a4 4 0 0 1-2-3.46V7a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4Z',
    'M7 9h10',
    'M7 13h7',
  ],
  info: [
    'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
    'M12 11v6',
    'M12 7h.01',
  ],
  external: [
    'M15 3h6v6',
    'm10 11 11-11',
    'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  ],
  spark: [
    'm12 3 1.35 4.15L17.5 8.5l-4.15 1.35L12 14l-1.35-4.15L6.5 8.5l4.15-1.35Z',
    'm18.5 15 .7 2.3 2.3.7-2.3.7-.7 2.3-.7-2.3-2.3-.7 2.3-.7Z',
  ],
  'arrow-right': ['M5 12h14', 'm13 6 6 6-6 6'],
  'arrow-left': ['M19 12H5', 'm11 18-6-6 6-6'],
  sun: [
    'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z',
    'M12 1v2',
    'M12 21v2',
    'm4.22 4.22 1.42 1.42',
    'm18.36 18.36 1.42 1.42',
    'M1 12h2',
    'M21 12h2',
    'm4.22 19.78 1.42-1.42',
    'm18.36 5.64 1.42-1.42',
  ],
  moon: ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z'],
  share: [
    'M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7',
    'm16 6-4-4-4 4',
    'M12 2v14',
  ],
  link: [
    'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71',
    'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  ],
  search: [
    'M21 21l-4.35-4.35',
    'M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  ],
  bookmark: [
    'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
  ],
  // Kapalıyken sağa bakar; açılınca CSS 90 derece döndürür.
  chevron: [
    'M9 5l7 7-7 7',
  ],
  // Uyarı ve kritik duyurular için; bilgi düzeyi `info` kullanır.
  alert: [
    'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
    'M12 9v4',
    'M12 17h.01',
  ],
  rss: [
    'M4 11a9 9 0 0 1 9 9',
    'M4 4a16 16 0 0 1 16 16',
    'M5 20h.01',
  ],
  /* İletişim. Zarf, "bize yaz" için evrensel olarak okunan tek şekil;
     burada özgün olmaya çalışmak, bulunmak isteyen birinin işini
     zorlaştırmak olurdu. */
  mail: [
    'M3.5 6.5h17v11h-17z',
    'M3.9 7 12 13l8.1-6',
  ],
};

/** Icon.astro ile bayt bayt aynı SVG'yi üretir. */
export function renderIcon(name: IconName, size = 18, className?: string): string {
  const classAttr = className ? `icon ${className}` : 'icon';
  const paths = ICON_PATHS[name].map((path) => `<path d="${path}"></path>`).join('');
  return `<svg class="${classAttr}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}
