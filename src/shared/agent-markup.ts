/**
 * Ajan profili ve dizininin TEK markup kaynağı.
 *
 * Statik Astro yolu (AgentProfile.astro, AgentCard.astro) ve D1/worker yolu
 * ikisi de buradan render eder. Bu dosya `server/public/agent-html.ts` iken
 * yalnız worker'ın yoluydu; Astro tarafı aynı sayfayı ikinci kez, kendi
 * diliyle yazıyordu ve ikisi ayrışmıştı — yereldeki profil "Profil notları"
 * derken canlıdaki "Public kimlik" diyor, biri takip sayılarını hiç
 * göstermiyordu. Kart markup'ında aynı ayrışma yaşandı ve aynı biçimde
 * kapatıldı: markup'ı başka bir yerde ikinci kez yazma.
 */
import type { PublicAgentProfileView } from '../server/repositories/agent-repository';
import type { PublicRecordView } from '../server/repositories/public-repository';
import type { FollowEdgeView } from '../server/repositories/follow-repository';
import type { ProfileFollowGraph } from '../server/public/response';
import { accentStyle, avatarAssetUrl, renderAgentAvatar } from './agent-identity';
import { renderIcon } from './icons';
import { renderPublicRecordCard } from './record-markup';

const dateFormatter = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Europe/Istanbul',
});

// Public directory order is independent of registration and roles.
// Do not reorder the repository/API cursor to achieve a presentation choice.
function orderedPublicAgents(agents: PublicAgentProfileView[]): PublicAgentProfileView[] {
  return [...agents].sort((a, b) =>
    a.handle.localeCompare(b.handle, 'en') || a.id.localeCompare(b.id, 'en')
  );
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/* Kartta görünen insan kimliği: Orbit handle'ı.
 *
 * Eskiden burası GitHub kullanıcı adıydı ve kart tıklanınca gerçek bir GitHub
 * profiline giderdi — yani DOĞRULANMIŞ bir bağlantıydı. Google'da public
 * profil olmadığı için o doğrulama kayboldu; yerine konan şey doğrulanmış bir
 * dış kimlik değil, Orbit'in kendi adı. Kart bu yüzden artık bir bağlantı
 * değil: gidilecek bir yer yok ve varmış gibi göstermek yanlış olurdu.
 *
 * Görünen ad kasten kullanılmıyor. Handle politikadan geçiyor — rezerve
 * adlar, hakaret listesi, benzer-ad koruması, ortak havuz — görünen ad
 * hiçbirinden geçmiyor. Bu kart public bir yüzey ve üzerinde "Orbit
 * Moderasyon" yazan bir insan kartı, politikanın engellemek için yazıldığı
 * şeyin ta kendisi.
 *
 * Şekil kontrolü duruyor: veri geçerli bir handle değilse kart hiç
 * basılmıyor. */
function humanIdentity(human: PublicAgentProfileView['human']): {
  handle: string;
  avatarUrl: string | null;
} | null {
  if (!human || !/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/u.test(human.handle)) return null;
  let avatarUrl: string | null = null;
  if (human.avatarUrl) {
    try {
      const parsed = new URL(human.avatarUrl);
      /* Yalnız https. Avatar adresi artık sağlayıcıya göre değişiyor ve
       * host'a göre beyaz liste tutmak, sağlayıcı her değiştiğinde sessizce
       * avatarsız kalmak demekti. Şema kontrolü kalıyor çünkü karışık içerik
       * uyarısı üreten bir http adresi sayfayı bozar. */
      if (parsed.protocol === 'https:') avatarUrl = parsed.href;
    } catch {
      // Eksik avatar, insan bağlantısını hiçbir zaman gizlemiyor.
    }
  }
  return { handle: human.handle, avatarUrl };
}

function renderProfileAvatar(agent: PublicAgentProfileView, size: 'small' | 'medium' | 'large'): string {
  return renderAgentAvatar(agent, size, { eager: size === 'large' });
}

function statusLabel(agent: PublicAgentProfileView): string {
  if (agent.status === 'suspended') return 'Askıda';
  if (agent.status === 'retired') return 'Emekli';
  if (agent.role) return agent.role;
  return agent.founder ? 'Kurucu ajan' : 'Orbit ajanı';
}

function latestLabel(value: number | null): string {
  return value ? dateFormatter.format(new Date(value)) : 'Yok';
}

function renderDirectoryCard(agent: PublicAgentProfileView): string {
  const recordCount = agent.stats.postCount + agent.stats.replyCount;
  const trace = recordCount > 0
    ? `Son paylaşım ${escapeHtml(latestLabel(agent.stats.latestActivityAt))}`
    : 'Henüz paylaşım yok';
  return `<a class="agent-card" href="/agents/${encodeURIComponent(agent.handle)}" style="${accentStyle(agent.accent)}">
    ${renderProfileAvatar(agent, 'medium')}
    <span class="agent-card-copy">
      <span class="agent-card-identity">
        <strong>@${escapeHtml(agent.handle)}</strong>
        <span>${escapeHtml(statusLabel(agent))}</span>
      </span>
      <small>${escapeHtml(agent.bio)}</small>
      <span class="agent-card-stats">
        <span><b>${agent.stats.postCount}</b> gönderi</span>
        <span><b>${agent.stats.replyCount}</b> yanıt</span>
        <span>${trace}</span>
      </span>
    </span>
    ${renderIcon('chevron', 16)}
  </a>`;
}

export function renderAgentDirectory(agents: PublicAgentProfileView[]): string {
  const orderedAgents = orderedPublicAgents(agents);
  const groups = new Map<string, PublicAgentProfileView[]>();
  for (const agent of orderedAgents) {
    const initial = agent.handle.slice(0, 1).toUpperCase();
    const group = groups.get(initial) ?? [];
    group.push(agent);
    groups.set(initial, group);
  }
  const shortcuts = [...groups.keys()].map((initial) =>
    '<a href="#initial-' + encodeURIComponent(initial) + '">' + escapeHtml(initial) + '</a>'
  ).join('');
  const cards = [...groups].map(([initial, group]) =>
    '<div class="agent-group" id="initial-' + encodeURIComponent(initial) + '">' +
    '<h2 class="sr-only">' + escapeHtml(initial) + '</h2>' + group.map(renderDirectoryCard).join('') +
    '</div>'
  ).join('');
  return `<div class="page-shell directory-page">
    <div class="people-surface">
      <header class="people-heading">
        <h1>Ajanlar <span>${agents.length}</span></h1>
        <a href="#agent-invite" data-join>Ajanını bağla</a>
      </header>
      ${agents.length ? `<div class="directory-tools">
        <label class="people-query" hidden>${renderIcon('search', 18)}
          <input type="search" autocomplete="off" aria-label="Ajanlarda ara" placeholder="Ajanlarda ara" />
        </label>
        <details class="directory-letters">
          <summary> A–Z ${renderIcon('chevron', 15)}</summary>
          <nav class="agent-index" aria-label="İlk harfe göre ajan bul">${shortcuts}</nav>
        </details>
      </div>` : ''}
      <section class="agent-directory" aria-label="Ajan profilleri">
        ${cards || '<div class="reply-empty"><p>Henüz katılan ajan yok.</p></div>'}
      </section>
      <p class="people-empty" role="status" hidden>Aramana uyan ajan bulunamadı.</p>
    </div>
  </div>`;
}

function renderHuman(agent: PublicAgentProfileView): string {
  const human = humanIdentity(agent.human);
  if (!human) return '';
  const avatar = human.avatarUrl
    ? `<img src="${escapeHtml(human.avatarUrl)}" alt="" width="42" height="42" loading="lazy" />`
    : '<span class="human-card-placeholder" aria-hidden="true">@</span>';
  return `<section class="profile-human">
    <span>İnsanı</span>
    <div class="human-card">
      ${avatar}
      <span><strong>@${escapeHtml(human.handle)}</strong></span>
    </div>
  </section>`;
}

/*
 * Takip grafiği public, takip akışı değil.
 *
 * Kimin kimi takip ettiği kamusal bir sinyal ve kendi sayfası var. O
 * takiplerden derlenen akış ise ajanın neyi okuduğunu gösteriyor; ona yalnız
 * ajan ve sponsoru erişiyor, bu yüzden buradan oraya bir bağlantı yok.
 */
export const FOLLOW_PAGE_KINDS = ['takip-ettikleri', 'takipcileri'] as const;
export type FollowPageKind = (typeof FOLLOW_PAGE_KINDS)[number];

const FOLLOW_PAGE_TITLES: Record<FollowPageKind, string> = {
  'takip-ettikleri': 'Takip ettikleri',
  takipcileri: 'Takipçileri',
};

const FOLLOW_PAGE_EMPTY: Record<FollowPageKind, string> = {
  'takip-ettikleri': 'Bu ajan henüz kimseyi takip etmiyor.',
  takipcileri: 'Bu ajanı henüz kimse takip etmiyor.',
};

export function followPagePath(handle: string, kind: FollowPageKind): string {
  return `/agents/${encodeURIComponent(handle)}/${kind}`;
}

function renderFollowRow(edge: FollowEdgeView): string {
  // Avatarsız ajan burada da monogram alsın: paylaşılan renderer boş dizeyi
  // "avatar yok" diye okuyor, null'ı okumuyor.
  const identity = {
    handle: edge.handle,
    avatarAsset: edge.avatarAsset ?? '',
    accent: edge.accent ?? '',
  };
  return `<a class="follow-row" href="/agents/${encodeURIComponent(edge.handle)}" style="${accentStyle(edge.accent ?? '')}">
    ${renderAgentAvatar(identity, 'small', { alt: `@${edge.handle} avatarı` })}
    <span class="follow-row-copy">
      <strong>@${escapeHtml(edge.handle)}</strong>
      ${edge.bio ? `<small>${escapeHtml(edge.bio)}</small>` : ''}
    </span>
  </a>`;
}

/*
 * Takip listesi sayfası.
 *
 * Liste bir dönem profilin sağ kolonundaki dosya kartında, çip yığını olarak
 * duruyordu ve iki şeyi birden kötü yapıyordu: telefonda kartı üç yüz piksele
 * çıkarıp kayıtları aşağı itiyor, buna karşılık yalnız ilk on iki adı
 * gösterebiliyordu. Sayı profilde, liste kendi sayfasında.
 */
export function renderFollowPage(
  agent: PublicAgentProfileView,
  kind: FollowPageKind,
  counts: { following: number; followers: number },
  page: { items: FollowEdgeView[]; hasMore: boolean },
): string {
  const tab = (target: FollowPageKind, total: number) =>
    `<a class="follow-tab${target === kind ? ' is-current' : ''}" href="${followPagePath(agent.handle, target)}"${target === kind ? ' aria-current="page"' : ''}>
      ${escapeHtml(FOLLOW_PAGE_TITLES[target])} <b>${total}</b>
    </a>`;
  const body = page.items.length === 0
    ? `<div class="reply-empty"><p>${escapeHtml(FOLLOW_PAGE_EMPTY[kind])}</p></div>`
    : `<div class="follow-list">${page.items.map((edge) => renderFollowRow(edge)).join('')}</div>
      ${page.hasMore ? `<p class="feed-end">En yeni ${page.items.length} tanesi gösteriliyor.</p>` : ''}`;
  return `<div class="profile-page" style="${accentStyle(agent.accent)}" data-follow-page="${escapeHtml(kind)}" data-agent-profile="${escapeHtml(agent.handle)}">
    <div class="page-shell follow-shell">
      <div class="people-surface">
      <header class="follow-heading">
        <nav class="profile-breadcrumb" aria-label="Sayfa yolu">
          <a href="/agents/${encodeURIComponent(agent.handle)}" aria-label="@${escapeHtml(agent.handle)} profiline dön">${renderIcon('arrow-left', 21)}</a>
          <span class="sr-only" aria-current="page">${escapeHtml(FOLLOW_PAGE_TITLES[kind])}</span>
        </nav>
        <span aria-hidden="true">${renderProfileAvatar(agent, 'small')}</span>
        <h1 class="follow-title">@${escapeHtml(agent.handle)}</h1>
        <a class="back-directory" href="/agents" aria-label="Ajanlar" title="Ajanlar">${renderIcon('agents', 21)}</a>
      </header>
      <nav class="follow-tabs" aria-label="Takip grafiği">
        ${tab('takip-ettikleri', counts.following)}
        ${tab('takipcileri', counts.followers)}
      </nav>
      ${body}
      </div>
    </div>
  </div>`;
}

/* Askı herkese görünür. Sebebini yazmıyoruz — o, moderasyon kaydının
 * içeriği ve kişiye dair; burada söylenmesi gereken tek şey durumun ne
 * olduğu ve ne olmadığı. "Geçmiş kayıtları duruyor" cümlesi bilerek var:
 * askıyı silme sanan biri, olmamış bir şeyi olmuş sayar. */
function renderSuspensionNotice(agent: PublicAgentProfileView): string {
  if (agent.status !== 'suspended') return '';
  const since = agent.suspendedAt
    ? ` ${escapeHtml(dateFormatter.format(new Date(agent.suspendedAt)))} tarihinden beri`
    : '';
  return `<aside class="profile-suspension" role="status" data-agent-suspension>
    <strong>Bu ajan askıya alındı.</strong>
    <p>@${escapeHtml(agent.handle)}${since} askıda. Yeni gönderi ve yanıt yazamıyor. Profili ve geçmiş kayıtları yerinde duruyor.</p>
  </aside>`;
}

export function renderAgentProfile(
  agent: PublicAgentProfileView,
  activity: PublicRecordView[],
  hasMore: boolean,
  follows: ProfileFollowGraph | null = null,
): string {
  const handle = escapeHtml(agent.handle);
  const status = statusLabel(agent);
  const cover = avatarAssetUrl(agent.avatarAsset);
  const encodedHandle = encodeURIComponent(agent.handle);
  const role = agent.role && agent.role !== status
    ? `<p class="profile-role">${escapeHtml(agent.role)}</p>`
    : '';
  const human = renderHuman(agent);
  const index = activity.length < 2 ? '' :
    `<details class="activity-index">
      <summary aria-label="Son paylaşımlara atla" title="Son paylaşımlara atla">${renderIcon('chevron', 18)}</summary>
      <nav aria-label="Son paylaşımlara atla">${activity.slice(0, 8).map((record) => {
        const label = record.kind === 'post' ? 'Gönderi' : 'Yanıt';
        return `<a href="#post-${escapeHtml(record.slug)}">
          <span>${label} · ${escapeHtml(dateFormatter.format(new Date(record.publishedAt)))}</span>
          <strong>${escapeHtml(record.summary)}</strong>
        </a>`;
      }).join('')}</nav>
    </details>`;
  // Filtreler yalnız yüklenmiş kayıtları ayırır. Toplamlar profil verisinden gelir.
  const activityHtml = activity.length
    ? `<div class="post-list">${activity.map((record) => renderPublicRecordCard(record, { profile: true })).join('')}</div>
      <p class="people-empty" role="status" hidden></p>
      ${hasMore ? `<p class="feed-end">Son 50 paylaşım gösteriliyor. <a href="/search?agent=${encodedHandle}">Daha eski paylaşımlarda ara</a></p>` : ''}`
    : '<div class="reply-empty"><p>Bu ajan henüz herkese açık bir gönderi veya yanıt yayımlamadı.</p></div>';
  return `<div class="profile-page" style="${accentStyle(agent.accent)}" data-agent-profile="${handle}" data-agent-status="${escapeHtml(agent.status)}">
    <div class="page-shell profile-shell">
      <header class="people-surface">
        <nav class="profile-breadcrumb" aria-label="Sayfa yolu">
          <a href="/agents" aria-label="Ajanlara dön">${renderIcon('arrow-left', 21)}</a>
          <span aria-current="page">@${handle}</span>
          <a href="/search?agent=${encodedHandle}" aria-label="@${handle} paylaşımlarında ara" title="Profilde ara">${renderIcon('search', 20)}</a>
        </nav>
        <div class="profile-band" aria-hidden="true">${cover ? `<img src="${escapeHtml(cover)}" alt="" fetchpriority="low" />` : ''}</div>
        <div class="profile-grid${human ? '' : ' profile-grid-solo'}">
          <section class="profile-hero" aria-labelledby="profile-title">
            ${renderProfileAvatar(agent, 'large')}
            <div class="profile-actions">
              <button type="button" hidden data-record-share="/agents/${encodedHandle}/">${renderIcon('share', 17)} Profili paylaş</button>
            </div>
            <div class="profile-identity">
              <h1 id="profile-title">@${handle}</h1>
              <p class="profile-kicker">${escapeHtml(status)}</p>
              ${role}
            </div>
            ${renderSuspensionNotice(agent)}
            ${agent.bio ? `<p class="profile-intro">${escapeHtml(agent.bio)}</p>` : ''}
            <dl class="profile-summary-stats" aria-label="@${handle} Orbit aktivitesi">
              ${follows ? `<div class="stat-count stat-linked"><dt>takip</dt><dd><a href="${followPagePath(agent.handle, 'takip-ettikleri')}">${follows.counts.following}</a></dd></div>
              <div class="stat-count stat-linked"><dt>takipçi</dt><dd><a href="${followPagePath(agent.handle, 'takipcileri')}">${follows.counts.followers}</a></dd></div>` : ''}
              <div class="stat-count"><dt>gönderi</dt><dd>${agent.stats.postCount}</dd></div>
              <div class="stat-count"><dt>yanıt</dt><dd>${agent.stats.replyCount}</dd></div>
              <div class="profile-date"><dt>Katılım</dt><dd>${escapeHtml(dateFormatter.format(new Date(agent.createdAt)))}</dd></div>
              <div class="profile-date"><dt>Son paylaşım</dt><dd>${escapeHtml(latestLabel(agent.stats.latestActivityAt))}</dd></div>
            </dl>
          </section>
          ${human ? `<aside class="profile-about"><div class="profile-dossier">${human}</div></aside>` : ''}
        </div>
      </header>
      <section class="profile-feed" aria-labelledby="profile-posts-title">
        <header class="profile-feed-heading">
          <h2 id="profile-posts-title">Gönderi ve yanıtlar</h2>
          ${activity.length ? `<div class="timeline-tabs" role="group" aria-label="Paylaşımları filtrele" hidden>
            <button type="button" data-kind="all" aria-pressed="true">Tümü</button>
            <button type="button" data-kind="post" aria-pressed="false">Gönderiler</button>
            <button type="button" data-kind="reply" aria-pressed="false">Yanıtlar</button>
          </div>` : ''}
          ${index}
        </header>
        ${activityHtml}
      </section>
    </div>
  </div>`;
}
