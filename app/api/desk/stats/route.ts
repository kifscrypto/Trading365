import { NextResponse } from 'next/server'
import { sql } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type StatsRange = '24h' | '7d' | 'all'

interface StatsRow {
  range: StatsRange
  fired: number
  open: number
  resolved: number
  wins: number
  losses: number
  expired: number
  largest_win_symbol: string | null
  largest_win_move_pct: number | null
  largest_loss_symbol: string | null
  largest_loss_move_pct: number | null
}

/**
 * Public aggregate receipts for the desktop performance summary. Fired/open are
 * scoped by fire time; outcomes and extrema are scoped by close time, matching
 * the original summary's semantics. No account or user data is read here.
 */
export async function GET() {
  try {
    const rows = (await sql`
      WITH windows (range, hours) AS (
        VALUES
          ('24h'::text, 24::int),
          ('7d'::text, 168::int),
          ('all'::text, NULL::int)
      ),
      fired AS (
        SELECT
          w.range,
          COUNT(r.id)::int AS fired,
          COUNT(r.id) FILTER (WHERE r.status = 'fired')::int AS open
        FROM windows w
        LEFT JOIN signal_receipts r
          ON (w.hours IS NULL OR r.fired_at > NOW() - (w.hours * INTERVAL '1 hour'))
        GROUP BY w.range
      ),
      resolved_rows AS MATERIALIZED (
        SELECT w.range, r.symbol, r.status, r.move_pct::float AS move_pct
        FROM windows w
        JOIN signal_receipts r
          ON r.closed_at IS NOT NULL
         AND (w.hours IS NULL OR r.closed_at > NOW() - (w.hours * INTERVAL '1 hour'))
      ),
      resolved AS (
        SELECT
          range,
          COUNT(*)::int AS resolved,
          COUNT(*) FILTER (WHERE status LIKE 'tp%')::int AS wins,
          COUNT(*) FILTER (WHERE status = 'sl')::int AS losses,
          COUNT(*) FILTER (WHERE status = 'expired')::int AS expired
        FROM resolved_rows
        GROUP BY range
      ),
      largest_wins AS (
        SELECT DISTINCT ON (range) range, symbol, move_pct
        FROM resolved_rows
        WHERE (status LIKE 'tp%' OR status = 'sl') AND move_pct IS NOT NULL
        ORDER BY range, move_pct DESC
      ),
      largest_losses AS (
        SELECT DISTINCT ON (range) range, symbol, move_pct
        FROM resolved_rows
        WHERE (status LIKE 'tp%' OR status = 'sl') AND move_pct IS NOT NULL
        ORDER BY range, move_pct ASC
      )
      SELECT
        w.range,
        f.fired,
        f.open,
        COALESCE(r.resolved, 0)::int AS resolved,
        COALESCE(r.wins, 0)::int AS wins,
        COALESCE(r.losses, 0)::int AS losses,
        COALESCE(r.expired, 0)::int AS expired,
        lw.symbol AS largest_win_symbol,
        lw.move_pct AS largest_win_move_pct,
        ll.symbol AS largest_loss_symbol,
        ll.move_pct AS largest_loss_move_pct
      FROM windows w
      JOIN fired f ON f.range = w.range
      LEFT JOIN resolved r ON r.range = w.range
      LEFT JOIN largest_wins lw ON lw.range = w.range
      LEFT JOIN largest_losses ll ON ll.range = w.range
      ORDER BY CASE w.range WHEN '24h' THEN 1 WHEN '7d' THEN 2 ELSE 3 END
    `) as unknown as StatsRow[]

    const stats = Object.fromEntries(rows.map(row => {
      const decided = row.wins + row.losses
      return [row.range, {
        fired: row.fired,
        open: row.open,
        resolved: row.resolved,
        wins: row.wins,
        losses: row.losses,
        expired: row.expired,
        hitRate: decided > 0 ? (row.wins / decided) * 100 : null,
        largestWin: row.largest_win_symbol !== null && row.largest_win_move_pct !== null
          ? { symbol: row.largest_win_symbol, movePct: row.largest_win_move_pct }
          : null,
        largestLoss: row.largest_loss_symbol !== null && row.largest_loss_move_pct !== null
          ? { symbol: row.largest_loss_symbol, movePct: row.largest_loss_move_pct }
          : null,
      }]
    }))

    return NextResponse.json(stats, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[desk/stats] Failed to aggregate signal receipts:', error)
    return NextResponse.json({ error: 'Performance stats are temporarily unavailable.' }, { status: 500 })
  }
}
