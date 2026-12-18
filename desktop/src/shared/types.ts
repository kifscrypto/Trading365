export type Exchange = 'okx' | 'hyperliquid'
export type Direction = 'long' | 'short'
export type SignalStatus = 'open' | 'tp1' | 'tp2' | 'tp3' | 'tp4' | 'tp5' | 'sl' | 'expired'
export type SourceStatus = 'ok' | 'degraded' | 'stale' | 'error'

export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface ScoreFactor {
  key: string
  label: string
  points: number
  max: number
}

export interface ScoreResult {
  score: number
  adjustedScore: number
  factors: ScoreFactor[]
  skip: boolean
  ema50: number | null
  ema200: number | null
  priceDistance: number | null
}

export interface MarketAsset {
  symbol: string
  exchange: Exchange
  price: number
  change24h: number
  funding: number
  openInterest: number
  volume24h: number
  candles4h: Candle[]
  shortScore?: ScoreResult
  longScore?: ScoreResult
}

export interface MarketContext {
  btcPrice: number | null
  ethPrice: number | null
  btcChange24h: number | null
  ethChange24h: number | null
  btcDominance: number | null
  fearGreed: number | null
  fearGreedLabel: string | null
  regime: 'uptrend' | 'downtrend' | 'neutral' | 'unknown'
  regimeDistance: number | null
}

export interface Signal {
  id: string
  symbol: string
  exchange: Exchange
  side: Direction
  entry: number
  stop: number
  targets: number[]
  score: number
  factors: ScoreFactor[]
  entryTriggers: string[]
  status: SignalStatus
  firedAt: string
  closedAt: string | null
  currentPrice: number
  candles1h: Candle[]
  candles4h: Candle[]
}

export interface NewsItem {
  id: string
  title: string
  url: string
  source: string
  publishedAt: string
  summary: string
  tags: string[]
  category: 'markets' | 'derivatives' | 'projects' | 'macro'
}

export interface CalendarEvent {
  id: string
  uid: string
  summary: string
  description: string
  start: string
  end: string | null
  allDay: boolean
  source: string
  importedAt: string
}

export interface SourceHealth {
  id: string
  label: string
  status: SourceStatus
  lastSuccess: string | null
  message: string | null
}

export interface LicensePayload {
  licenseId: string
  orderId: string
  product: 't365-desk'
  majorVersion: 1
  issuedAt: string
  updatesUntil: string
}

export type LicenseStatus = 'unconfigured' | 'trial' | 'active' | 'expired' | 'invalid'

export interface LicenseState {
  status: LicenseStatus
  licenseId: string | null
  updatesUntil: string | null
  trialStartedAt: string
  trialEndsAt: string
}

export interface AppState {
  schemaVersion: 1
  appVersion: string
  dataFile: string
  phase: 'ready' | 'refreshing' | 'degraded'
  message: string | null
  watchlist: string[]
  alertedSignalIds: string[]
  assets: MarketAsset[]
  signals: Signal[]
  site: SiteFeed
  news: NewsItem[]
  events: CalendarEvent[]
  market: MarketContext
  sources: SourceHealth[]
  lastUpdated: string | null
  licenseRecord: LicensePayload | null
  trialStartedAt: string
  license: LicenseState
}

export type SiteSignalSource = 'alert' | 'candidate'

/** A signal currently published by the trading365.org scanner. */
export interface SiteSignal {
  id: string
  source: SiteSignalSource
  sourceId: number
  symbol: string
  exchange: string
  side: Direction
  entry: number
  stop: number | null
  targets: number[]
  hits: number
  score: number | null
  firedAt: string
  live: boolean
}

/** A resolved public receipt shown in the desktop Resolved archive tab. */
export interface SiteResolvedSignal extends SiteSignal {
  publicId: string
  status: SignalStatus
  closedAt: string | null
  movePct: number | null
}

/** Lazily loaded chart and fire-time reasoning for one mirrored site signal. */
export interface SiteSignalDetail extends SiteSignal {
  status: SignalStatus
  closedAt: string | null
  currentPrice: number | null
  change24h: number | null
  exitPrice: number | null
  movePct: number | null
  rawScore: number | null
  marketCondition: string | null
  setupReasons: string[]
  entryReasons: string[]
  candles1h: Candle[]
  candles4h: Candle[]
  chartError: string | null
}

/** A resolved signal that reached at least TP1, as published by the site. */
export interface SiteWin {
  symbol: string
  exchange: string
  side: Direction
  /** Price move in percent; on a short a negative move is a profit. */
  pctChange: number
  tp: number
  scannedAt: string
}

export type SiteStatsRange = '24h' | '7d' | 'all'

export interface SiteExtreme {
  symbol: string
  /** Signed favourable move: targets are positive and stops are negative. */
  movePct: number
}

/** Aggregate receipt outcomes for one performance-summary window. */
export interface SiteStats {
  fired: number
  open: number
  resolved: number
  wins: number
  losses: number
  expired: number
  hitRate: number | null
  largestWin: SiteExtreme | null
  largestLoss: SiteExtreme | null
}

/** Everything the app mirrors from the site's public endpoints. */
export interface SiteFeed {
  open: SiteSignal[]
  /** Latest page of resolved public receipts; undefined when its fetch failed. */
  history?: SiteResolvedSignal[]
  historyTotal?: number
  wins: SiteWin[]
  stats?: Record<SiteStatsRange, SiteStats>
  regime: string
  lastSignalAt: string | null
  updatedAt: string | null
  error: string | null
}

/** An approved banner destination resolved in the main process by ID. */
export interface BannerLink {
  id: string
  name: string
  url: string
}

export interface Partner {
  id: string
  name: string
  label: string
  offer: string
  url: string
}

export interface UpdateInfo {
  currentVersion: string
  latestVersion: string
  downloadUrl: string
  pageUrl: string
  notes: string | null
  releasedAt: string | null
}

export type UpdateState = 'idle' | 'available' | 'downloading' | 'downloaded' | 'error'

export interface UpdateStatus {
  state: UpdateState
  percent: number | null
  version: string | null
}

export interface T365Api {
  getPartners(): Promise<readonly Partner[]>
  getState(): Promise<AppState>
  refresh(): Promise<AppState>
  getSiteSignal(source: SiteSignalSource, sourceId: number, side: Direction): Promise<SiteSignalDetail>
  toggleWatchlist(symbol: string): Promise<AppState>
  toggleAlert(signalId: string): Promise<AppState>
  importCalendar(): Promise<AppState>
  activateLicense(key: string): Promise<AppState>
  exportBackup(): Promise<{ saved: boolean; path?: string }>
  openExternal(url: string): Promise<void>
  openPartner(partnerId: string): Promise<void>
  openBanner(bannerId: string): Promise<void>
  getUpdate(): Promise<UpdateInfo | null>
  openUpdate(): Promise<void>
  onUpdate(callback: (info: UpdateInfo | null) => void): () => void
  installUpdate(): Promise<void>
  getUpdateStatus(): Promise<UpdateStatus>
  onUpdateStatus(callback: (status: UpdateStatus) => void): () => void
  onState(callback: (state: AppState) => void): () => void
}

export interface BackupResult {
  saved: boolean
  path?: string
}
