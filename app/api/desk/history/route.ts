import { NextResponse } from "next/server"
import { EXCHANGE_LABEL } from "@/app/api/scanner/_core"
import { getArchivePage, parseArchiveFilters, type Receipt } from "@/lib/signals/public"

export const dynamic = "force-dynamic"
export const revalidate = 0

function finite(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null
  const parsed = typeof value === "number" ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function historySignal(receipt: Receipt) {
  const hits = receipt.status.startsWith("tp") ? Number(receipt.status.slice(2)) : 0
  const targets = [receipt.tp1, receipt.tp2, receipt.tp3, receipt.tp4, receipt.tp5]
    .map(finite)
    .filter((value): value is number => value !== null)
  return {
    id: receipt.public_id,
    publicId: receipt.public_id,
    source: "alert",
    sourceId: receipt.source_id,
    pair: receipt.symbol.replace(/USDT$/i, ""),
    exchange: EXCHANGE_LABEL[receipt.exchange] ?? receipt.exchange,
    direction: receipt.side,
    entry: finite(receipt.entry_price),
    stop: finite(receipt.stop_price),
    targets,
    tp1: hits >= 1,
    tp2: hits >= 2,
    tp3: hits >= 3,
    tp4: hits >= 4,
    tp5: hits >= 5,
    score: receipt.score,
    time: new Date(receipt.fired_at).toISOString(),
    live: false,
    status: receipt.status,
    closedAt: receipt.closed_at,
    movePct: finite(receipt.move_pct),
  }
}

/** The same resolved-receipt page and filters used by the public /signals archive. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const filters = parseArchiveFilters(Object.fromEntries(params))
  try {
    const archive = await getArchivePage(filters, true)
    return NextResponse.json({
      signals: archive.rows.map(historySignal),
      total: archive.total,
      page: archive.page,
      pageSize: archive.pageSize,
      pages: archive.pages,
    }, { headers: { "Cache-Control": "no-store, max-age=0" } })
  } catch (error) {
    console.error("[desk/history] archive failed:", error)
    return NextResponse.json({ error: "Resolved receipts could not be loaded." }, {
      status: 500,
      headers: { "Cache-Control": "no-store, max-age=0" },
    })
  }
}
