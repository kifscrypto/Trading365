import type {
  Candle, Direction, SignalStatus, SiteExtreme, SiteFeed, SiteResolvedSignal, SiteSignal, SiteSignalDetail,
  SiteSignalSource, SiteStats, SiteStatsRange, SiteWin,
} from '../shared/types'

/**
 * The site's scanner is the source of truth. The app mirrors it rather than
 * re-inventing it: an earlier build ran its own local scanner and therefore
 * disagreed with trading365.org on every screen.
 *
 * All endpoints are public and need no auth:
 *   /api/live              -> open signals (what /dashboard renders)
 *   /api/scanner/wins      -> resolved signals that reached a target
 *   /api/desk/stats        -> aggregate receipt outcomes for all summary ranges
 *   /api/desk/history      -> latest resolved receipts from the public archive
 *   /api/desk/signal       -> lazy chart candles and fire-time reasoning
 */
const LIVE_URL = 'https://trading365.org/api/live'
const WINS_URL = 'https://trading365.org/api/scanner/wins'
const STATS_URL = 'https://trading365.org/api/desk/stats'
const SIGNAL_URL = 'https://trading365.org/api/desk/signal'
const HISTORY_URL = 'https://trading365.org/api/desk/history'
const STATS_RANGES = ['24h', '7d', 'all'] as const

/** The site's fixed target ladder; protective stops come from each stored row. */
const TIERS = [1.5, 2.5, 4, 6, 8]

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
  if (value === null || value === undefined || value === '') return null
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
    const hits = [item.tp1, item.tp2, item.tp3, item.tp4, item.tp5].filter(Boolean).length
    return [{
      id: String(item.id ?? `${symbol}-${firedAt}`),
      source: item.source === 'candidate' ? 'candidate' : 'alert',
      sourceId: number(item.sourceId) ?? 0,
      symbol,
      exchange,
      side,
      entry,
      stop: number(item.stop),
      targets: targetsFor(entry, side),
      hits,
      score,
      firedAt,
      live: item.live === true,
    }]
  })
}

function parseHistory(payload: unknown): SiteResolvedSignal[] {
  const rows = (payload as { signals?: unknown })?.signals
  if (!Array.isArray(rows)) throw new Error('Invalid history response from trading365.org')
  return rows.flatMap(row => {
    const item = row as Record<string, unknown>
    const signal = parseOpen({ signals: [row] })[0]
    const status = detailStatus(item.status)
    if (!signal || status === 'open') return []
    const targets = priceList(item.targets)
    return [{
      ...signal,
      targets: targets.length ? targets : signal.targets,
      publicId: typeof item.publicId === 'string' ? item.publicId : signal.id,
      status,
      closedAt: typeof item.closedAt === 'string' ? item.closedAt : null,
      movePct: number(item.movePct),
    }]
  })
}

async function getHistory(): Promise<Pick<SiteFeed, 'history' | 'historyTotal'>> {
  const payload = await getJson(HISTORY_URL)
  return {
    history: parseHistory(payload),
    historyTotal: number((payload as { total?: unknown })?.total) ?? undefined,
  }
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

function invalidStats(): never {
  throw new Error('Invalid stats response from trading365.org')
}

function count(value: unknown): number {
  if (value === null || value === undefined || value === '') invalidStats()
  const parsed = number(value)
  if (parsed === null || !Number.isInteger(parsed) || parsed < 0) invalidStats()
  return parsed
}

function parseExtreme(value: unknown): SiteExtreme | null {
  if (value === null) return null
  if (!value || typeof value !== 'object') invalidStats()
  const item = value as Record<string, unknown>
  const symbol = typeof item.symbol === 'string' ? item.symbol.trim().toUpperCase() : ''
  const movePct = item.movePct === null || item.movePct === undefined ? null : number(item.movePct)
  if (!symbol || movePct === null) invalidStats()
  return { symbol, movePct }
}

function parseWindowStats(value: unknown): SiteStats {
  if (!value || typeof value !== 'object') invalidStats()
  const item = value as Record<string, unknown>
  const hitRate = item.hitRate === null ? null : number(item.hitRate)
  if ((hitRate === null && item.hitRate !== null) || (hitRate !== null && (hitRate < 0 || hitRate > 100))) invalidStats()
  return {
    fired: count(item.fired),
    open: count(item.open),
    resolved: count(item.resolved),
    wins: count(item.wins),
    losses: count(item.losses),
    expired: count(item.expired),
    hitRate,
    largestWin: parseExtreme(item.largestWin),
    largestLoss: parseExtreme(item.largestLoss),
  }
}

function parseStats(payload: unknown): Record<SiteStatsRange, SiteStats> {
  if (!payload || typeof payload !== 'object') invalidStats()
  const source = payload as Record<string, unknown>
  const entries = STATS_RANGES.map(range => [range, parseWindowStats(source[range])] as const)
  return Object.fromEntries(entries) as Record<SiteStatsRange, SiteStats>
}

export async function getSiteFeed(): Promise<SiteFeed> {
  const [liveResult, winsResult, statsResult, historyResult] = await Promise.allSettled([
    getJson(LIVE_URL), getJson(WINS_URL), getJson(STATS_URL).then(parseStats), getHistory(),
  ])
  const open = liveResult.status === 'fulfilled' ? parseOpen(liveResult.value) : []
  const wins = winsResult.status === 'fulfilled' ? parseWins(winsResult.value) : []
  const stats = statsResult.status === 'fulfilled' ? statsResult.value : undefined
  const history = historyResult.status === 'fulfilled' ? historyResult.value.history : undefined
  const historyTotal = historyResult.status === 'fulfilled' ? historyResult.value.historyTotal : undefined
  const reasons = [liveResult, winsResult, statsResult, historyResult]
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
    history,
    historyTotal,
    wins,
    stats,
    regime,
    lastSignalAt,
    updatedAt: new Date().toISOString(),
    error: reasons.length ? reasons.join('; ') : null,
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function priceList(value: unknown): number[] {
  return Array.isArray(value) ? value.map(number).filter((item): item is number => item !== null) : []
}

function candles(value: unknown): Candle[] {
  if (!Array.isArray(value)) return []
  return value.flatMap(row => {
    const item = row as Record<string, unknown>
    const time = number(item.time)
    const open = number(item.open)
    const high = number(item.high)
    const low = number(item.low)
    const close = number(item.close)
    const volume = number(item.volume)
    if (time === null || open === null || high === null || low === null || close === null || volume === null) return []
    return [{ time, open, high, low, close, volume }]
  })
}

function detailStatus(value: unknown): SignalStatus {
  return ['open', 'tp1', 'tp2', 'tp3', 'tp4', 'tp5', 'sl', 'expired'].includes(String(value))
    ? value as SignalStatus
    : 'open'
}

export async function getSiteSignal(
  source: SiteSignalSource,
  sourceId: number,
  side: Direction,
): Promise<SiteSignalDetail> {
  if (!['alert', 'candidate'].includes(source) || !Number.isSafeInteger(sourceId) || sourceId <= 0 || !['long', 'short'].includes(side)) {
    throw new Error('Invalid mirrored signal identity. Refresh the live signals and try again.')
  }
  const url = new URL(SIGNAL_URL)
  url.searchParams.set('source', source)
  url.searchParams.set('id', String(sourceId))
  url.searchParams.set('side', side)
  const payload = await getJson(url.toString())
  const item = payload as Record<string, unknown>
  const symbol = typeof item.symbol === 'string' ? item.symbol : ''
  const entry = number(item.entry)
  const firedAt = typeof item.firedAt === 'string' ? item.firedAt : ''
  if (!symbol || entry === null || !firedAt || Number.isNaN(Date.parse(firedAt))) {
    throw new Error('Invalid signal detail response from trading365.org')
  }
  return {
    id: String(item.id ?? sourceId),
    source,
    sourceId,
    symbol,
    exchange: typeof item.exchange === 'string' ? item.exchange : '',
    side,
    entry,
    stop: number(item.stop),
    targets: priceList(item.targets),
    hits: number(item.hits) ?? 0,
    score: number(item.score),
    firedAt,
    live: item.live === true,
    status: detailStatus(item.status),
    closedAt: typeof item.closedAt === 'string' ? item.closedAt : null,
    currentPrice: number(item.currentPrice),
    change24h: number(item.change24h),
    exitPrice: number(item.exitPrice),
    movePct: number(item.movePct),
    rawScore: number(item.rawScore),
    marketCondition: typeof item.marketCondition === 'string' ? item.marketCondition : null,
    setupReasons: stringList(item.setupReasons),
    entryReasons: stringList(item.entryReasons),
    candles1h: candles(item.candles1h),
    candles4h: candles(item.candles4h),
    chartError: typeof item.chartError === 'string' ? item.chartError : null,
  }
}
