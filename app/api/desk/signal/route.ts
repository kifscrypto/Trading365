import { NextResponse } from "next/server"
import { neon } from "@/lib/sql"
import {
  EXCHANGE_LABEL,
  bitunix1hKlines,
  bitunixKlines,
  hyperliquid1hKlines,
  hyperliquidKlines,
  mexcKlines,
  okx1hKlines,
  okxKlines,
  weex1hKlines,
  weexKlines,
  type Kline,
  type SqlClient,
} from "@/app/api/scanner/_core"
import { signalLabels } from "@/lib/signals/public"

export const dynamic = "force-dynamic"
export const revalidate = 0

type Row = Record<string, unknown>
type Side = "long" | "short"
type Source = "alert" | "candidate"
type Status = "open" | "tp1" | "tp2" | "tp3" | "tp4" | "tp5" | "sl" | "expired"

const TIERS = [1.5, 2.5, 4, 6, 8]
const ENTRY_REASON_KEYS = new Set([
  "macd_1h_cross", "rsi_1h_falling", "bearish_engulf",
  "rsi_1h_turn_up", "engulf_near_200", "ema_bounce_hl",
])
const noStore = { headers: { "Cache-Control": "no-store, max-age=0" } }

function finite(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function iso(value: unknown): string | null {
  if (!value) return null
  const date = new Date(value as string)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function reasonKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string")
  if (typeof value !== "string" || !value) return []
  try {
    return reasonKeys(JSON.parse(value))
  } catch {
    // scanner_signals uses TEXT[], while the alert tables use JSONB. Neon
    // normally decodes both, but accepting the array literal keeps old rows safe.
    if (value.startsWith("{") && value.endsWith("}")) {
      return value.slice(1, -1).split(",").map(item => item.trim().replace(/^"|"$/g, "")).filter(Boolean)
    }
    return [value]
  }
}

async function getRow(sql: SqlClient, source: Source, side: Side, id: number): Promise<Row | null> {
  if (source === "candidate") {
    const rows = await sql`
      SELECT id, symbol, exchange, direction, price_at_signal AS entry_price, stop_price,
             score, raw_score, signals, market_condition, scanned_at AS fired_at
      FROM scanner_signals
      WHERE id = ${id} AND direction = ${side} AND score >= 7
        AND scanned_at > NOW() - INTERVAL '24 hours'
      LIMIT 1
    `
    return (rows[0] as Row | undefined) ?? null
  }

  if (side === "long") {
    const rows = await sql`
      SELECT id, symbol, exchange, 'long'::text AS direction, entry_price, stop_price,
             adjusted_score AS score, score AS raw_score, signals, entry_signals,
             market_condition, triggered_at AS fired_at, closed_at, tp_result, stopped,
             tp1_alerted, tp2_alerted, tp3_alerted, tp4_alerted, tp5_alerted
      FROM telegram_alerts_long
      WHERE id = ${id}
      LIMIT 1
    `
    return (rows[0] as Row | undefined) ?? null
  }

  const rows = await sql`
    SELECT id, symbol, exchange, 'short'::text AS direction, entry_price, stop_price,
           adjusted_score AS score, score AS raw_score, signals, entry_signals,
           market_condition, triggered_at AS fired_at, closed_at, tp_result, stopped,
           tp1_alerted, tp2_alerted, tp3_alerted, tp4_alerted, tp5_alerted
    FROM telegram_alerts
    WHERE id = ${id}
    LIMIT 1
  `
  return (rows[0] as Row | undefined) ?? null
}

async function getReceiptRow(sql: SqlClient, side: Side, sourceId: number): Promise<Row | null> {
  const sourceTable = side === "long" ? "telegram_alerts_long" : "telegram_alerts"
  const rows = await sql`
    SELECT * FROM signal_receipts
    WHERE source_table = ${sourceTable} AND source_id = ${sourceId}
    LIMIT 1
  `
  return (rows[0] as Row | undefined) ?? null
}

function loadKlines(exchange: string, symbol: string, timeframe: "1h" | "4h"): Promise<Kline[]> {
  const base = symbol.replace(/USDT$/i, "").toUpperCase()
  switch (exchange.toLowerCase()) {
    case "okx":
      return timeframe === "1h" ? okx1hKlines(`${base}-USDT-SWAP`) : okxKlines(`${base}-USDT-SWAP`)
    case "hyperliquid":
      return timeframe === "1h" ? hyperliquid1hKlines(base) : hyperliquidKlines(base)
    case "mexc":
      return mexcKlines(`${base}_USDT`, timeframe === "1h" ? "Min60" : "Hour4", timeframe === "1h" ? 105 : 200)
    case "weex":
      return timeframe === "1h" ? weex1hKlines(`cmt_${base.toLowerCase()}usdt`) : weexKlines(`cmt_${base.toLowerCase()}usdt`)
    case "bitunix":
      return timeframe === "1h" ? bitunix1hKlines(`${base}USDT`) : bitunixKlines(`${base}USDT`)
    default:
      return Promise.resolve([])
  }
}

function toCandles(rows: Kline[]) {
  return rows.flatMap(row => {
    const rawTime = finite(row[0])
    const open = finite(row[1])
    const high = finite(row[2])
    const low = finite(row[3])
    const close = finite(row[4])
    const volume = finite(row[5])
    if (rawTime === null || open === null || high === null || low === null || close === null || volume === null) return []
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0) return []
    return [{
      time: rawTime < 1_000_000_000_000 ? rawTime * 1000 : rawTime,
      open, high, low, close, volume,
    }]
  }).sort((a, b) => a.time - b.time)
}

function statusFor(row: Row, source: Source, firedAt: string): Status {
  if (source === "candidate") return "open"
  const recorded = String(row.tp_result ?? "").toLowerCase()
  if (/^tp[1-5]$/.test(recorded)) return recorded as Status
  for (let level = 5; level >= 1; level--) {
    if (row[`tp${level}_alerted`] === true) return `tp${level}` as Status
  }
  if (recorded === "sl" || row.stopped === true) return "sl"
  if (row.closed_at || Date.now() - Date.parse(firedAt) >= 48 * 3_600_000) return "expired"
  return "open"
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const source = params.get("source")
  const side = params.get("side")
  const sourceId = Number(params.get("id"))
  if ((source !== "alert" && source !== "candidate") || (side !== "long" && side !== "short") ||
      !Number.isSafeInteger(sourceId) || sourceId <= 0) {
    return NextResponse.json({ error: "A valid source, side, and signal id are required." }, { status: 400, ...noStore })
  }

  try {
    const sql = neon(process.env.DATABASE_URL!) as SqlClient
    const row = await getRow(sql, source, side, sourceId)
    if (!row) return NextResponse.json({ error: "This signal record could not be found." }, { status: 404, ...noStore })
    const rawFiredAt = iso(row.fired_at)
    const receipt = source === "alert" ? await getReceiptRow(sql, side, sourceId) : null
    const resolvedReceipt = receipt && receipt.status !== "fired" ? receipt : null
    const inLiveWindow = rawFiredAt !== null && Date.now() - Date.parse(rawFiredAt) < 24 * 3_600_000
    // Raw alert ids are sequential. Outside the live window, only records that
    // have resolved into the public receipt archive may be read through this API.
    if (source === "alert" && !inLiveWindow && !resolvedReceipt) {
      return NextResponse.json({ error: "This signal record is not public." }, { status: 404, ...noStore })
    }

    const levelRow = resolvedReceipt ?? row
    const symbol = String(levelRow.symbol).replace(/USDT$/i, "").toUpperCase()
    const exchange = String(levelRow.exchange).toLowerCase()
    const firedAt = resolvedReceipt ? iso(resolvedReceipt.fired_at) : rawFiredAt
    const entry = finite(levelRow.entry_price)
    if (!symbol || !firedAt || entry === null || entry <= 0) {
      return NextResponse.json({ error: "The stored signal is incomplete." }, { status: 422, ...noStore })
    }

    const [hourlyResult, fourHourResult] = await Promise.allSettled([
      loadKlines(exchange, symbol, "1h"), loadKlines(exchange, symbol, "4h"),
    ])
    const candles1h = hourlyResult.status === "fulfilled" ? toCandles(hourlyResult.value) : []
    const candles4h = fourHourResult.status === "fulfilled" ? toCandles(fourHourResult.value) : []
    const targets = resolvedReceipt
      ? [resolvedReceipt.tp1, resolvedReceipt.tp2, resolvedReceipt.tp3, resolvedReceipt.tp4, resolvedReceipt.tp5]
        .map(finite).filter((value): value is number => value !== null && value > 0)
      : TIERS.map(pct => entry * (1 + (side === "short" ? -pct : pct) / 100))
    const status = resolvedReceipt ? String(resolvedReceipt.status) as Status : statusFor(row, source, firedAt)
    const hits = status.startsWith("tp") ? Number(status.slice(2)) : 0
    const storedStop = finite(levelRow.stop_price)
    const stop = storedStop !== null && storedStop > 0 ? storedStop : null
    const exitPrice = hits ? targets[hits - 1] ?? null : status === "sl" ? stop : null
    const movePct = resolvedReceipt
      ? finite(resolvedReceipt.move_pct)
      : exitPrice === null ? null : (side === "short" ? entry - exitPrice : exitPrice - entry) / entry * 100
    const latestCandle = candles1h.at(-1) ?? candles4h.at(-1)
    const dayAgoCandle = candles1h.length > 24 ? candles1h[candles1h.length - 25] : null
    const currentPrice = latestCandle?.close ?? null
    const change24h = currentPrice !== null && dayAgoCandle?.close
      ? (currentPrice - dayAgoCandle.close) / dayAgoCandle.close * 100
      : null
    const closedAt = resolvedReceipt ? iso(resolvedReceipt.closed_at) : source === "alert" ? iso(row.closed_at) : null
    const storedReasons = reasonKeys(row.signals)
    const setupReasons = source === "candidate" ? storedReasons.filter(key => !ENTRY_REASON_KEYS.has(key)) : storedReasons
    const entryReasons = source === "candidate"
      ? storedReasons.filter(key => ENTRY_REASON_KEYS.has(key))
      : reasonKeys(row.entry_signals)

    return NextResponse.json({
      id: String(sourceId),
      source,
      sourceId,
      symbol,
      exchange: EXCHANGE_LABEL[exchange] ?? exchange,
      side,
      entry,
      stop,
      targets,
      hits,
      score: finite(levelRow.score),
      rawScore: finite(levelRow.raw_score),
      firedAt,
      live: Date.now() - Date.parse(firedAt) < 30 * 60 * 1000,
      status,
      closedAt,
      currentPrice,
      change24h,
      exitPrice,
      movePct,
      marketCondition: typeof row.market_condition === "string" ? row.market_condition : null,
      setupReasons: signalLabels(setupReasons),
      entryReasons: signalLabels(entryReasons),
      candles1h,
      candles4h,
      chartError: candles1h.length || candles4h.length ? null : "The exchange did not return candles for this market.",
    }, noStore)
  } catch (error) {
    console.error("[desk/signal] detail failed:", error)
    return NextResponse.json({ error: "Signal details could not be loaded." }, { status: 500, ...noStore })
  }
}
