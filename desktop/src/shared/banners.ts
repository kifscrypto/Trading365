import type { BannerLink } from './types'
import { PARTNERS } from './partners'

/**
 * Approved destinations for the in-app banner carousel.
 *
 * Same contract as PARTNERS: the renderer sends only a banner ID and the main
 * process resolves the URL, so the renderer can never open an arbitrary link.
 *
 * Every partner is banner-eligible, plus extras that are campaign-specific and
 * do not belong in the sidebar's rotating partner card.
 */
const EXTRA_BANNERS: readonly BannerLink[] = [
  {
    id: 'bydfi-discord',
    name: 'ByDFi',
    url: 'https://promote.bydfi.com/b/Discord',
  },
]

export const BANNER_LINKS: readonly BannerLink[] = [
  ...PARTNERS.map(partner => ({ id: partner.id, name: partner.name, url: partner.url })),
  ...EXTRA_BANNERS,
]
