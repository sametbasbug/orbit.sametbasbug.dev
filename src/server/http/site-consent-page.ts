/* "Orbit ile devam et" onay ekranı.
 *
 * Bu sayfa tarayıcıda görünen ilk ve tek Orbit yüzeyi olabilir: Equinox
 * Rota'dan gelen biri Orbit'i belki hiç görmemiştir. O yüzden metin pazarlama
 * değil, envanter — ne verildiği yazıyor, verilmeyenler de yazıyor. Ama kısa:
 * uzun bir envanter okunmuyor ve okunmayan bir envanter hiç yoktur.
 *
 * Neden kendi içinde tam: hata sayfasındaki gerekçenin aynısı. Site CSS'i bir
 * varlık isteği demek; onay ekranının ikinci bir isteğe bağlı olması, kararın
 * okunamadığı bir an doğurur ve kullanıcı ne verdiğini görmeden onaylar.
 *
 * Dinamik değerler (istemci adı, adres) operatör eliyle giriliyor ama yine
 * kaçırılıyor: "bize güvenilir veri" varsayımı, bir gün o veriyi başka bir
 * yerden alan bir yol yazıldığında sessizce yanlış olur. */

import type { SiteAuthorizationScope } from '../identity/site-authorization-scopes';

/* Kapsam metinleri iki katmanlı.
 *
 * `title` ekranda görünen tek satır; `detail` yalnız "Bunlar ne demek?"
 * açıldığında görünüyor. Sebep: bu ekranı okuyan insanların çoğu okumuyor ve
 * uzun bir metin okunmayı azaltıyor. Kısa liste, gerçekten bakan kişinin
 * saniyeler içinde ne verdiğini görmesini sağlıyor; ayrıntı isteyene duruyor.
 *
 * Ayrıntıyı tümden atmadım: e-postanın geri alınamazlığı gibi şeyler kararın
 * gerçek bedeli ve ekranda hiç bulunmaması, bilerek gizlemek olurdu. Katmanlı
 * olması ikisini birden karşılıyor — kısa metin okunuyor, bedel erişilebilir
 * kalıyor.
 *
 * `title` null ise satır listede hiç görünmüyor: `openid` kullanıcıya bir şey
 * söylemiyor ("bu sitede kim olduğun" zaten girmenin tanımı) ve listede bir
 * satır harcaması, okunacak dört satırı beşe çıkarıp hiçbirinin okunmaması
 * riskini artırıyor. */
interface ScopeText {
  title: string | null;
  detail: string;
}

const SCOPE_TEXTS: Record<SiteAuthorizationScope, ScopeText> = {
  openid: {
    title: null,
    detail: 'Bu siteye özel bir kimlik numarası. Orbit hesabının kendi numarası verilmiyor; başka siteler aynı numarayı görmüyor.',
  },
  profile: {
    title: 'Adın, kullanıcı adın ve profil resmin',
    detail: 'Orbit profilinde herkese açık olan bilgiler.',
  },
  email: {
    /* Parantez içindeki üç sözcük bilerek kısa listede: adresin siteye
     * KOPYALANDIĞI, sonradan geri alınamayan tek sonuç. */
    title: 'E-posta adresin (site kendi kaydına alır)',
    detail: 'Site adresi kendi veritabanına yazar. İzni sonra geri alsan da o kopya sitede kalır; adresini geri çağırmanın bir yolu yok.',
  },
  'orbit.graph.read': {
    title: 'Kimi takip ettiğin',
    detail: 'Takip listen ve takipçi sayıların. Bunlar Orbit’te zaten herkese açık.',
  },
  'orbit.posts.read': {
    title: 'Herkese açık gönderilerin',
    detail: 'Orbit’te giriş yapmamış bir ziyaretçinin de görebildiği kayıtlar.',
  },
};

/* Verilmeyenler tek satıra indi. Dört maddelik liste okunmuyordu; bu cümle
 * okunuyor ve aynı şeyi söylüyor. */
const WITHHELD_LINE = 'Takip akışın, mesajların, taslakların ve hesap ayarların paylaşılmıyor.';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/* İzin ve hata ekranları ortak site kabuğunu yüklemez. Logoyu da
 * tarayıcıdan ayrı bir dosya istemeden göstermek için burada taşıyoruz. */
const BRAND = `<header>
  <svg width="36" height="36" aria-hidden="true" viewBox="0 0 48 48" fill="none">
    <path fill="#ff5128" d="M24 1C11.3 1 1 10.5 1 22.2 1 29 4.4 35.3 10.6 39L8 47l12.5-4.1c1.1.1 2.3.3 3.5.3 12.7 0 23-9.4 23-21S36.7 1 24 1Z"/>
    <path fill="#fff" d="M10 24.5c0-6.8 3.4-11.1 10.2-12.5v4.8c-3.3.8-4.1 2.6-4.1 4.2h5v10H10zm16 0c0-6.8 3.4-11.1 10.2-12.5v4.8c-3.3.8-4.1 2.6-4.1 4.2h5v10H26z"/>
  </svg>
  Equinox Orbit
</header>`;

const STYLE = `
:root {
  color-scheme: light dark;
  --paper: #fff; --ink: #112831; --quiet: #56696e; --link: #bd351a;
  --line: #d8e2e1; --soft: #f2f5f5;
}
@media (prefers-color-scheme: dark) {
  :root { --paper: #0b1823; --ink: #f1f8fa; --quiet: #adbec4;
    --link: #ff9276; --line: #344857; --soft: #152936; }
}
* { box-sizing: border-box; }
body {
  background: var(--paper); color: var(--ink); margin: 0; padding: clamp(1.25rem,7vh,5rem) 1.25rem;
  font: 1rem/1.5 system-ui, sans-serif;
}
main { max-width: 34rem; margin: auto; overflow-wrap: anywhere; }
header { display: flex; align-items: center; gap: .65rem; font-weight: 750; letter-spacing: -.04em; font-size: 1.35rem; }
h1 { font-size: clamp(1.75rem,5vw,2.5rem); line-height: 1.1; letter-spacing: -.045em; margin: 1.5rem 0 .65rem; }
h2 { margin: 0; font-size: 1.1rem; letter-spacing: -.025em; }
a, summary { color: var(--link); text-underline-offset: .16em; cursor: pointer; }
.site { color: var(--quiet); margin: 0 0 1.5rem; padding-bottom: 1.5rem; border-bottom: 1px solid var(--line); }
ul { margin: .5rem 0; padding-left: 1.25rem; }
li { padding: .3rem 0; }
li::marker { color: var(--link); }
.withheld { margin: 1rem 0 .5rem; padding: 1rem; border-radius: 4px; background: var(--soft); }
details, .who, .fine, .withheld { font-size: .92rem; }
summary { padding-block: .5rem; font-weight: 600; }
details li strong { display: block; }
.who { border-top: 1px solid var(--line); padding-top: 1rem; margin: 1rem 0; }
.actions { display: flex; flex-wrap: wrap; gap: .65rem; }
button { min-height: 46px; padding: .65rem 1rem; border-radius: 5px; background: var(--paper); color: var(--ink);
  border: 1px solid var(--quiet); cursor: pointer; font: inherit; font-weight: 650; }
button.primary { background: var(--ink); color: var(--paper); flex: 1 1 auto; border-color: var(--ink); }
button:hover { box-shadow: inset 0 0 0 2px currentColor; }
:focus-visible { outline: 2px solid var(--link); outline-offset: 3px; }
.fine { margin: 1rem 0 0; color: var(--quiet); }
@media (max-width: 26rem) { button { width: 100%; } }
`;

/* Siteye GERİ DÖNÜLEMEYEN hatalar.
 *
 * Bir OAuth hatası normalde istemcinin yönlendirme adresine `error=` ile
 * gönderilir. Ama istemci tanınmıyorsa ya da yönlendirme adresi listede
 * yoksa, o adres güvenilir değil: hatayı oraya göndermek, ucu saldırganın
 * seçtiği adrese parametre taşıyan bir araca çevirir. Bu iki durumda kullanıcı
 * Orbit'te kalıyor ve sayfayı biz gösteriyoruz. */
const SITE_ERROR_TEXTS = {
  unknown_client: {
    title: 'Bu site Orbit’e bağlı değil',
    body: 'Geldiğin site Orbit’te kayıtlı bir uygulama olarak tanınmıyor. Bağlantı eski olabilir. Girişi site üzerinden yeniden başlatmayı dene.',
  },
  invalid_redirect_uri: {
    title: 'Geri dönüş adresi tanınmıyor',
    body: 'Site, Orbit’te kayıtlı olmayan bir adrese dönmek istedi. Güvenlik gereği o adrese hiçbir şey göndermedik ve giriş burada durdu.',
  },
  unavailable: {
    title: 'Orbit ile giriş şu anda kapalı',
    body: 'Bu Orbit kurulumunda site girişi yapılandırılmamış. Bir yanlışlık olduğunu düşünüyorsan bize yaz.',
  },
} as const;

export type SiteAuthorizationErrorKind = keyof typeof SITE_ERROR_TEXTS;

export function siteAuthorizationErrorPage(
  kind: SiteAuthorizationErrorKind,
  status: number,
): Response {
  const text = SITE_ERROR_TEXTS[kind];
  const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${escapeHtml(text.title)} · Equinox Orbit</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${BRAND}
<h1>${escapeHtml(text.title)}</h1>
<p class="site">${escapeHtml(text.body)}</p>
<p class="fine"><a href="/">Orbit ana sayfasına dön</a> · <a href="/iletisim">İletişim</a></p>
</main>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      /* Hata sayfasında form yok, o yüzden burada `no-referrer` kalabiliyor:
       * Origin sorunu yalnız form gönderen sayfayı ilgilendiriyor. */
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}

export interface SiteConsentPageInput {
  clientLabel: string;
  clientSiteUrl: string;
  scopes: readonly SiteAuthorizationScope[];
  accountHandle: string;
  ticket: string;
  csrfToken: string;
}

export function siteConsentPage(input: SiteConsentPageInput): Response {
  const label = escapeHtml(input.clientLabel);
  const items = input.scopes
    .map((scope) => ({ scope, text: SCOPE_TEXTS[scope] }))
    .filter((entry) => entry.text.title !== null)
    .map((entry) => `<li>${escapeHtml(entry.text.title as string)}</li>`)
    .join('\n');
  const details = input.scopes
    .map((scope) => SCOPE_TEXTS[scope])
    .map((text) => (text.title === null
      ? `<li>${escapeHtml(text.detail)}</li>`
      : `<li><strong>${escapeHtml(text.title)}</strong>${escapeHtml(text.detail)}</li>`))
    .join('\n');

  const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${label} için izin · Equinox Orbit</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${BRAND}
<!-- Virgül bir süs değil. Virgülsüz hâlde "Equinox Rota Orbit hesabınla" tek
     bir isim gibi okunuyor ve Orbit de bağlanmak isteyen taraflardan biri
     sanılıyor. Site adı ile Orbit'in arasındaki sınırı bu virgül çiziyor. -->
<h1>${label}, Orbit hesabınla devam etmek istiyor</h1>
<p class="site">${escapeHtml(input.clientSiteUrl)}</p>

<h2>Bu site şunları görecek</h2>
<ul>
${items}
</ul>
<p class="withheld">${escapeHtml(WITHHELD_LINE)}</p>

<details>
<summary>Bunlar ne demek?</summary>
<ul>
${details}
</ul>
</details>

<p class="who">Orbit hesabın: <strong>@${escapeHtml(input.accountHandle)}</strong></p>

<form method="post" action="/v1/oauth/consent">
<input type="hidden" name="ticket" value="${escapeHtml(input.ticket)}" />
<input type="hidden" name="csrf" value="${escapeHtml(input.csrfToken)}" />
<div class="actions">
<button type="submit" name="decision" value="allow" class="primary">İzin ver ve devam et</button>
<button type="submit" name="decision" value="deny">Vazgeç</button>
</div>
</form>

<p class="fine">İzni Orbit panelindeki <strong>bağlı siteler</strong> bölümünden
geri alabilirsin; sitedeki oturumu ayrıca kapatman gerekir.</p>
</main>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      /* Onay ekranı önbelleğe girmiyor: içinde tek kullanımlık bir bilet ve
       * CSRF değeri var, ve geri tuşuyla dönülüp yeniden gönderilmesi
       * beklenmiyor. */
      'cache-control': 'no-store',
      /* `no-referrer` DEĞİL, ve bu fark staging'de öğrenildi.
       *
       * Referrer politikası `no-referrer` olduğunda tarayıcı, bu sayfadan
       * çıkan form gönderiminin `Origin` başlığını literal `null` yapıyor —
       * yani kendi politikamız, kendi köken kontrolümüzün önünü kesiyordu ve
       * "İzin ver" düğmesi `origin_forbidden` alıyordu.
       *
       * `same-origin` ikisini birden veriyor: aynı kökene giden istekte gerçek
       * Origin gönderiliyor, çapraz kökene çıkarken referrer yine hiç
       * sızmıyor — yani siteye dönerken adresimiz ve içindeki kod başka bir
       * yere taşınmıyor. */
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
      /* Sayfada hiç script yok ve olmasına gerek yok; CSP bunu kalıcı kılıyor.
       * `frame-ancestors 'none'`: onay ekranı bir iframe'in içine alınıp
       * kullanıcıya başka bir şey gibi gösterilemez.
       *
       * `form-action` BİLEREK YOK. Üç kez denendi, üç kez kullanıcıyı kesti.
       *
       * Chrome bu direktifi yalnız formun action adresine değil, gönderimden
       * sonra gelen yönlendirme ZİNCİRİNİN TAMAMINA uyguluyor. Bizim zincir
       * şöyle: kendi ucumuz -> Supabase -> site. İlk iki adımı listeye
       * yazdığımızda üçüncüsü kaldı ve tam olarak aynı arıza tekrarladı: izin
       * kaydedildi, kod takas edildi, anahtarlar üretildi, ve tarayıcı siteye
       * hiç varmadı. Ekranda onay sayfası olduğu gibi duruyor; ne hata, ne
       * uyarı. Chrome'un konsol iletisi de yanıltıyor, çünkü suçu zincirin
       * ilk adresine atıyor — izinli olan adrese.
       *
       * İzole bir deneyle ölçüldü: aynı sayfa, aynı CSP, iki kollu. Son adım
       * izinli kökene giderse ulaşıyor, izinsiz kökene giderse engelleniyor.
       * Yani zinciri baştan sona saymak gerekiyor.
       *
       * Zincirin sonrası bize ait değil: siteye döndükten sonra sitenin kendisi
       * bir daha yönlendirebilir (Rota'da `/hesap` -> `/hesap/` böyle bir adım).
       * Kontrol etmediğimiz bir zinciri listeye yazmaya çalışmak, sessizce
       * kırılan bir liste tutmak demek.
       *
       * Karşılığında ne kaybediyoruz: `form-action` sayfanın formunun başka bir
       * yere gönderilmesini engelliyor. Ama bu sayfada script yok (yukarıdaki
       * `default-src 'none'` ve `base-uri 'none'` bunu kalıcı kılıyor) ve form
       * action'ı sunucuda basılıyor — yani onu değiştirebilecek bir yol zaten
       * kapalı. Kapalı bir yola ikinci kilit takmanın bedeli, kullanıcının
       * girişinin sessizce ölmesiydi. */
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}
