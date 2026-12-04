// ============================================================================
// LEGACY_WORDPRESS_REDIRECTS — pattern-based 301 scaffold for old WP URLs.
// These are best-guess prefix/pattern matches mapped to the closest current
// destination. Specific old-URL redirects live in nextConfig.redirects() below
// and take precedence (they are listed first).
// TODO: Populate exact sources from the GSC 404 report + Wayback Machine.
// ============================================================================
const LEGACY_WORDPRESS_REDIRECTS = [
  // Exchange reviews (destinations verified against current article paths)
  { source: '/:s(weex-review.*)',      destination: '/no-kyc/weex-review',            permanent: true },
  { source: '/:s(bingx-review.*)',     destination: '/reviews/bingx-review',          permanent: true },
  { source: '/:s(blofin.*)',           destination: '/no-kyc/blofin-review',          permanent: true },
  { source: '/:s(xt-review.*)',        destination: '/reviews/xt-review',             permanent: true },
  { source: '/:s(xt-com.*)',           destination: '/reviews/xt-review',             permanent: true },
  // Comparisons / guides
  { source: '/:s(bybit-vs-bingx.*)',   destination: '/comparisons/bybit-vs-bingx',    permanent: true },
  // NOTE: crypto-prop-trading actually lives under /reviews, not /comparisons.
  { source: '/:s(crypto-prop-trading.*)', destination: '/reviews/crypto-prop-trading', permanent: true },
  { source: '/:s(cex-vs-dex.*)',       destination: '/comparisons/cex-vs-dex',        permanent: true },
  // WordPress taxonomy / archive patterns
  { source: '/category/:path*',        destination: '/reviews',                       permanent: true },
  { source: '/tag/:path*',             destination: '/',                              permanent: true },
  // WordPress date-permalink pattern /YYYY/MM/slug — exact slug match is a TODO
  // (can't query the DB from static config), so fall back to /reviews.
  { source: '/:year(\\d{4})/:month(\\d{2})/:slug*', destination: '/reviews',          permanent: true },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  serverExternalPackages: ['geoip-lite'],
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '89p58lkunvtbseuz.public.blob.vercel-storage.com' },
    ],
  },
  // Files the two OG card routes read with fs at render time. Nothing imports
  // them and they are not under public/, so they have to be copied into the
  // function explicitly — without this the social cards lose their bold face
  // and their brand mark. Matched by filename rather than by route path on
  // purpose: Next matches these keys with picomatch, where `[public_id]` reads
  // as a character class (see collect-build-traces.js), so a route key for a
  // dynamic segment is a parsing trap. They are the only opengraph-image routes
  // in the app.
  outputFileTracingIncludes: {
    '**/opengraph-image': ['./assets/**/*'],
  },
  async rewrites() {
    return [
      // Ops dashboard — static build baked into public/ops (see scripts/sync-ops.mjs).
      // Next does not serve public/index.html at the bare directory path, so
      // rewrite /ops and /ops/ to it explicitly. Assets resolve directly.
      {
        source: '/ops',
        destination: '/ops/index.html',
      },
      {
        source: '/ops/',
        destination: '/ops/index.html',
      },
      {
        source: '/llms.txt',
        destination: '/api/llms',
      },
      {
        source: '/:locale(es|pt|de|fr|ja|ko|ru|zh-CN|zh-TW)/llms.txt',
        destination: '/api/llms/:locale',
      },
    ]
  },
  async redirects() {
    return [
      // www + /desk in one hop (otherwise www -> /desk -> /terminal is a chain).
      { source: '/desk', has: [{ type: 'host', value: 'www.trading365.org' }], destination: 'https://trading365.org/terminal', permanent: true },

      // www -> non-www (must be first)
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'www.trading365.org' }],
        destination: 'https://trading365.org/:path*',
        permanent: true,
      },

      // T365 Desk was renamed T365 Terminal. /api/desk/* is deliberately NOT
      // redirected: installed apps call /api/desk/version and /api/desk/download.
      { source: '/desk', destination: '/terminal', permanent: true },

      // ============================================
      // OLD WORDPRESS ARTICLE URLS -> NEW PATHS
      // 301 permanent redirects to preserve SEO equity
      // ============================================

      // Duplicate article removed 2026-08-21 (pipeline re-generated a topic
      // already published manually) — fold its URL into the surviving one.
      {
        source: '/guides/best-crypto-exchange-canada',
        destination: '/guides/best-crypto-exchange-for-canadians',
        permanent: true,
      },

      // --- Binance ---
      {
        source: '/binance-exchange-tutorial-how-to-register-and-use-the-binance-exchange/:path*',
        destination: '/reviews/binance-review-2026',
        permanent: true,
      },

      // --- Exchange Reviews ---
      {
        source: '/weex-exchange-review-2025-unleashing-400x-leverage-no-kyc-trading-with-exclusive-bonuses/:path*',
        destination: '/reviews/weex-review',
        permanent: true,
      },
      {
        source: '/coinex-exchange-review-2025-is-it-safe-worth-using/:path*',
        destination: '/reviews/coinex-review',
        permanent: true,
      },
      {
        source: '/bydfi-cryptocurrency-exchange-review-updated/:path*',
        destination: '/comparisons/bydfi-vs-kucoin-which-crypto-exchange',
        permanent: true,
      },
      {
        source: '/toobit-exchange-review-vip-pass-low-fees-big-bonuses/:path*',
        destination: '/reviews/toobit-review',
        permanent: true,
      },
      {
        source: '/xt-exchange-review-2025-is-it-worth-signing-up/:path*',
        destination: '/reviews/xt-review',
        permanent: true,
      },
      {
        source: '/what-is-crypto-prop-trading-how-it-works-why-its-gaining-traction-in-2025/:path*',
        destination: '/reviews/crypto-prop-trading',
        permanent: true,
      },
      {
        source: '/are-exchange-tokens-worth-holding-in-2025-pros-cons-explained/:path*',
        destination: '/reviews/exchange-tokens-worth-holding',
        permanent: true,
      },
      {
        source: '/crypto-exchanges-to-avoid-in-2025/:path*',
        destination: '/reviews/crypto-exchanges-to-avoid',
        permanent: true,
      },
      {
        source: '/bingx-review-2025-pros-cons-bonuses-for-crypto-traders/:path*',
        destination: '/reviews/bingx-review',
        permanent: true,
      },

      // --- No-KYC Exchanges ---
      {
        source: '/bitunix-exchange-review-2026-a-rising-no-kyc-futures-platform/:path*',
        destination: '/no-kyc/bitunix-review',
        permanent: true,
      },
      {
        source: '/weex-vs-blofin-2025-fees-leverage-kyc-limits-cards-copy-trading-compared/:path*',
        destination: '/no-kyc/weex-vs-blofin',
        permanent: true,
      },
      {
        source: '/is-it-safe-to-use-no-kyc-exchanges-in-2025/:path*',
        destination: '/no-kyc/is-it-safe-no-kyc-exchanges',
        permanent: true,
      },
      {
        source: '/kcex-exchange-review-no-kyc-high-leverage-but-whats-the-catch/:path*',
        destination: '/no-kyc/kcex-review',
        permanent: true,
      },
      {
        source: '/blofin-com-exchange-review-2025-the-next-gen-platform-for-crypto-derivatives/:path*',
        destination: '/no-kyc/blofin-review',
        permanent: true,
      },

      // --- Comparisons ---
      {
        source: '/weex-vs-bydfi-2026-two-powerful-exchanges-for-modern-traders/:path*',
        destination: '/comparisons/weex-vs-bydfi',
        permanent: true,
      },
      {
        source: '/best-crypto-exchanges-2025-complete-guide-to-kyc-vs-no-kyc-u-s-options/:path*',
        destination: '/comparisons/best-crypto-exchanges-guide',
        permanent: true,
      },
      {
        source: '/top-5-cryptocurrency-exchanges-for-usa-residents-in-2025/:path*',
        destination: '/comparisons/top-exchanges-usa',
        permanent: true,
      },
      {
        source: '/cex-vs-dex-whats-the-difference-which-should-you-choose-2025-guide/:path*',
        destination: '/comparisons/cex-vs-dex',
        permanent: true,
      },
      {
        source: '/bybit-vs-bingx-2025-which-exchange-wins-for-crypto-trading/:path*',
        destination: '/comparisons/bybit-vs-bingx',
        permanent: true,
      },
      {
        source: '/top-5-no-kyc-crypto-exchanges-in-2025-trade-privately-claim-bonuses/:path*',
        destination: '/no-kyc/best-no-kyc-exchanges',
        permanent: true,
      },

      // --- Bonuses ---
      {
        source: '/best-crypto-exchange-sign-up-bonuses-2026-update/:path*',
        destination: '/bonuses/best-signup-bonuses',
        permanent: true,
      },
      {
        source: '/top-3-crypto-exchange-bonuses-right-now-august/:path*',
        // Destinations must be live pages. This one used to point at
        // /bonuses/top-exchange-bonuses, which is an UNPUBLISHED draft — and
        // getArticleBySlug filters `published = true`, so the article route 404s
        // for it by design. An old inbound URL therefore 301'd straight into a
        // 404. The category hub is the honest landing place until it is published.
        destination: '/bonuses',
        permanent: true,
      },

      // --- Old WordPress Category URLs ---
      {
        source: '/category/exchange-reviews/:path*',
        destination: '/reviews',
        permanent: true,
      },
      {
        source: '/category/comparisons/:path*',
        destination: '/comparisons',
        permanent: true,
      },
      {
        source: '/category/no-kyc-exchanges/:path*',
        destination: '/no-kyc',
        permanent: true,
      },
      {
        source: '/category/best-exchange-bonuses/:path*',
        destination: '/bonuses',
        permanent: true,
      },
      {
        source: '/category/referral-bonuses/:path*',
        destination: '/bonuses',
        permanent: true,
      },

      // --- Misc / Off-topic (redirect to homepage) ---
      {
        source: '/19-indoor-recess-games-to-energize-elementary-students/:path*',
        destination: '/',
        permanent: true,
      },

      // --- WordPress system pages ---
      {
        source: '/wp-admin/:path*',
        destination: '/',
        permanent: true,
      },
      {
        source: '/wp-login.php',
        destination: '/',
        permanent: true,
      },
      {
        source: '/wp-content/:path*',
        destination: '/',
        permanent: true,
      },
      {
        source: '/author/:path*',
        destination: '/about',
        permanent: true,
      },

      // Pattern-based legacy WordPress fallbacks (specific rules above win).
      ...LEGACY_WORDPRESS_REDIRECTS,
    ]
  },
}

export default nextConfig
