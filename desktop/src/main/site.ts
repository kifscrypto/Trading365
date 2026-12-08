import type { Direction, SiteFeed, SiteSignal, SiteWin } from '../shared/types'

/**
 * The site's scanner is the source of truth. The app mirrors it rather than
 * re-inventing it: an earlier build ran its own local scanner and therefore
 * disagreed with trading365.org on every screen.
 *
 * Both endpoints are public and need no auth:
 *   /api/live              -> open signals (what /dashboard renders)
 *   /api/scanner/wins      -> resolved signals that reached a target
 */
const LIVE_URL = 'https://trading365.org/api/live'
const WINS_URL = 'https://trading365.org/api/scanner/wins'

/**
 * The site's tier ladder is fixed: targets at 1.5% / 2.5% / 4% / 6% / 8% and a
 * 2% stop. /api/live sends only entry + tp1..tp3 flags, so the levels are
 * reconstructed from that same model — this is arithmetic, not a guess.
 */
const TIERS = [1.5, 2.5, 4, 6, 8]
const STOP_PCT = 2

function targetsFor(entry: number, side: Direction): number[] {
  const sign = side === 'short' ? -1 : 1
  return TIERS.map(pct => entry * (1 + (sign * pct) / 100))
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'T365-Terminal/1.3' },
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} from ${new URL(url).hostname}`)
  return response.json()
}

function number(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function parseOpen(payload: unknown): SiteSignal[] {
  const rows = (payload as { signals?: unknown })?.signals
  if (!Array.isArray(rows)) return []
  return rows.flatMap(row => {
    const item = row as Record<string, unknown>
    const entry = number(item.entry)
    const score = number(item.score)
    const symbol = typeof item.pair === 'string' ? item.pair.trim().toUpperCase() : ''
    const side = item.direction === 'long' ? 'long' : item.direction === 'short' ? 'short' : null
    const firedAt = typeof item.time === 'string' ? item.time : ''
    const exchange = typeof item.exchange === 'string' ? item.exchange : ''
    if (!symbol || !side || entry === null || !firedAt || Number.isNaN(Date.parse(firedAt))) return []
    const hits = [item.tp1, item.tp2, item.tp3].filter(Boolean).length
    return [{
      id: String(item.id ?? `${symbol}-${firedAt}`),
      symbol,
      exchange,
      side,
      entry,
      stop: entry * (1 + (side === 'short' ? STOP_PCT : -STOP_PCT) / 100),
      targets: targetsFor(entry, side),
      hits,
      score: score ?? 0,
      firedAt,
      live: item.live === true,
    }]
  })
}

function parseWins(payload: unknown): SiteWin[] {
  const rows = (payload as { wins?: unknown })?.wins
  if (!Array.isArray(rows)) return []
  return rows.flatMap(row => {
    const item = row as Record<string, unknown>
    const pctChange = number(item.pctChange)
    const scannedAt = typeof item.scannedAt === 'string' ? item.scannedAt : ''
    const symbol = typeof item.symbol === 'string' ? item.symbol.replace(/USDT$/, '') : ''
    const side = item.side === 'long' ? 'long' : item.side === 'short' ? 'short' : null
    if (pctChange === null || !symbol || !side || !scannedAt || Number.isNaN(Date.parse(scannedAt))) return []
    return [{
      symbol,
      exchange: typeof item.exchange === 'string' ? item.exchange : '',
      side,
      pctChange,
      tp: number(item.tp) ?? 0,
      scannedAt,
    }]
  })
}

export async function getSiteFeed(): Promise<SiteFeed> {
  const [liveResult, winsResult] = await Promise.allSettled([getJson(LIVE_URL), getJson(WINS_URL)])
  const open = liveResult.status === 'fulfilled' ? parseOpen(liveResult.value) : []
  const wins = winsResult.status === 'fulfilled' ? parseWins(winsResult.value) : []
  const reasons = [liveResult, winsResult]
    .filter(result => result.status === 'rejected')
    .map(result => (result as PromiseRejectedResult).reason as Error)
    .map(error => error?.message ?? 'unknown error')
  const regime = liveResult.status === 'fulfilled'
    ? String((liveResult.value as { regime?: { verdict?: unknown } })?.regime?.verdict ?? 'unknown')
    : 'unknown'
  const lastSignalAt = liveResult.status === 'fulfilled'
    ? (typeof (liveResult.value as { regime?: { lastSignalAt?: unknown } })?.regime?.lastSignalAt === 'string'
      ? String((liveResult.value as { regime: { lastSignalAt: string } }).regime.lastSignalAt)
      : null)
    : null
  return {
    open,
    wins,
    regime,
    lastSignalAt,
    updatedAt: new Date().toISOString(),
    error: reasons.length ? reasons.join('; ') : null,
  }
}
