import type { ChannelAnalyticsRow, ItemAnalyticsRow } from '../types';
import type {
  HourlyTrafficResult,
  HourlyTrafficRow,
  PaymentBreakdownResult,
  PaymentBreakdownRow,
  RawChannelAnalyticsRow,
  RawItemAnalyticsRow,
  ReportItemAnalyticsResult,
  ReportRepository,
  SalesSummaryBreakdownRow,
  SalesSummaryGroupBy,
  SalesSummaryResult,
} from './types';
import { hasDbColumn } from '../modules/operating-shifts';

const COMPLETED_STATUSES_SQL = `('DONE', 'PICKED_UP', 'PAID')`;
const CANCELLED_STATUSES_SQL = `('CANCELLED', 'REJECTED')`;

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function createReportRepository(db: D1Database): ReportRepository {
  return {
    async getItemAnalytics(
      tenantId: string,
      startUtcIso: string,
      endUtcIso: string
    ): Promise<ReportItemAnalyticsResult> {
      const { results } = await db.prepare(
        `SELECT 
           oi.item_name,
           oi.category_name,
           SUM(oi.quantity) AS total_quantity,
           SUM(oi.subtotal) AS total_sales,
           COUNT(DISTINCT oi.order_key) AS order_appearances,
           GROUP_CONCAT(oi.selected_options, '|||') AS all_options_raw
         FROM order_items oi
         JOIN orders o ON oi.order_key = o.key
         WHERE oi.tenant_id = ?
           AND o.status IN ('DONE', 'PICKED_UP', 'PAID')
           AND oi.created_at >= ?
           AND oi.created_at <= ?
         GROUP BY oi.item_name
         ORDER BY total_quantity DESC, total_sales DESC`
      ).bind(tenantId, startUtcIso, endUtcIso).all<RawItemAnalyticsRow>();

      const rawRows = results || [];
      let totalItemsSold = 0;
      let totalRevenue = 0;

      const items: ItemAnalyticsRow[] = rawRows.map(r => {
        const qty = Number(r.total_quantity) || 0;
        const sales = Number(r.total_sales) || 0;
        const appearances = Number(r.order_appearances) || 0;
        totalItemsSold += qty;
        totalRevenue += sales;

        // Parse options breakdown
        const optionsBreakdown: { [optName: string]: number } = {};
        const allOptRaw = String(r.all_options_raw || '');
        if (allOptRaw) {
          const optionChunks = allOptRaw.split('|||');
          for (const chunk of optionChunks) {
            try {
              const parsed = JSON.parse(chunk.trim());
              if (Array.isArray(parsed)) {
                for (const opt of parsed) {
                  const choiceName = opt.choice || opt.name || (typeof opt === 'string' ? opt : '');
                  if (choiceName) {
                    optionsBreakdown[choiceName] = (optionsBreakdown[choiceName] || 0) + 1;
                  }
                }
              }
            } catch { }
          }
        }

        return {
          itemName: r.item_name,
          categoryName: r.category_name || 'Món chính',
          totalQuantity: qty,
          totalSales: sales,
          orderAppearances: appearances,
          optionsBreakdown: Object.keys(optionsBreakdown).length > 0 ? optionsBreakdown : undefined
        };
      });

      // Count distinct total orders in range with status DONE, PICKED_UP, PAID
      const orderCountRow = await db.prepare(
        `SELECT COUNT(DISTINCT o.key) as total_orders
         FROM orders o
         WHERE o.tenant_id = ?
           AND o.status IN ('DONE', 'PICKED_UP', 'PAID')
           AND o.created_at >= ?
           AND o.created_at <= ?`
      ).bind(tenantId, startUtcIso, endUtcIso).first<{ total_orders: number }>();

      const totalOrders = Number(orderCountRow?.total_orders) || 0;

      let channels: ChannelAnalyticsRow[] = [];
      if (await hasDbColumn(db, 'orders', 'channel_label')) {
        const chRes = await db.prepare(
          `SELECT
             COALESCE(o.channel_id, 'direct') AS channel_id,
             COALESCE(NULLIF(TRIM(o.channel_label), ''), '一般點餐') AS channel_label,
             COUNT(DISTINCT o.key) AS total_orders,
             COALESCE(SUM(o.total_amount), 0) AS total_sales,
             SUM(CASE WHEN o.dining_option = 'dine_in' THEN 1 ELSE 0 END) AS dine_in_count,
             SUM(CASE WHEN o.dining_option = 'takeaway' THEN 1 ELSE 0 END) AS takeaway_count
           FROM orders o
           WHERE o.tenant_id = ?
             AND o.status IN ('DONE', 'PICKED_UP', 'PAID')
             AND o.created_at >= ?
             AND o.created_at <= ?
           GROUP BY COALESCE(o.channel_id, 'direct'), COALESCE(NULLIF(TRIM(o.channel_label), ''), '一般點餐')
           ORDER BY total_sales DESC, total_orders DESC`
        ).bind(tenantId, startUtcIso, endUtcIso).all<RawChannelAnalyticsRow>();
        channels = (chRes.results || []).map((row) => ({
          channelId: String(row.channel_id || 'direct'),
          channelLabel: String(row.channel_label || '一般點餐'),
          totalOrders: Number(row.total_orders) || 0,
          totalSales: Number(row.total_sales) || 0,
          dineInCount: Number(row.dine_in_count) || 0,
          takeawayCount: Number(row.takeaway_count) || 0,
        }));
      }

      return {
        items,
        ...(channels.length > 0 ? { channels } : {}),
        totalItemsSold,
        totalRevenue,
        totalOrders
      };
    },

    async getSalesSummary(
      tenantId: string,
      startUtcIso: string,
      endUtcIso: string,
      groupBy: SalesSummaryGroupBy = 'none'
    ): Promise<SalesSummaryResult> {
      const hasTotalAmount = await hasDbColumn(db, 'orders', 'total_amount');
      const revenueExpr = hasTotalAmount
        ? `COALESCE(SUM(CASE WHEN o.status IN ${COMPLETED_STATUSES_SQL} THEN o.total_amount ELSE 0 END), 0)`
        : `0`;

      const aggRow = await db.prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN o.status IN ${COMPLETED_STATUSES_SQL} THEN 1 ELSE 0 END), 0) AS completed_orders,
           COALESCE(SUM(CASE WHEN o.status IN ${CANCELLED_STATUSES_SQL} THEN 1 ELSE 0 END), 0) AS cancelled_orders,
           ${revenueExpr} AS total_revenue
         FROM orders o
         WHERE o.tenant_id = ?
           AND o.created_at >= ?
           AND o.created_at <= ?`
      ).bind(tenantId, startUtcIso, endUtcIso).first<{
        completed_orders: number;
        cancelled_orders: number;
        total_revenue: number;
      }>();

      const completedOrders = Number(aggRow?.completed_orders) || 0;
      const cancelledOrders = Number(aggRow?.cancelled_orders) || 0;
      let totalRevenue = Number(aggRow?.total_revenue) || 0;

      if (!hasTotalAmount && completedOrders > 0) {
        const fallbackRev = await db.prepare(
          `SELECT COALESCE(SUM(oi.subtotal), 0) AS total_revenue
           FROM order_items oi
           JOIN orders o ON oi.order_key = o.key
           WHERE oi.tenant_id = ?
             AND o.status IN ${COMPLETED_STATUSES_SQL}
             AND o.created_at >= ?
             AND o.created_at <= ?`
        ).bind(tenantId, startUtcIso, endUtcIso).first<{ total_revenue: number }>();
        totalRevenue = Number(fallbackRev?.total_revenue) || 0;
      }

      const totalRelevant = completedOrders + cancelledOrders;
      const cancelRatePct = totalRelevant > 0 ? roundOneDecimal((cancelledOrders / totalRelevant) * 100) : 0;
      const avgOrderValue = completedOrders > 0 ? roundOneDecimal(totalRevenue / completedOrders) : 0;

      let breakdown: SalesSummaryBreakdownRow[] | undefined;
      if (groupBy === 'day') {
        const res = await db.prepare(
          `SELECT
             strftime('%Y-%m-%d', datetime(o.created_at, '+8 hours')) AS grp_key,
             COUNT(DISTINCT o.key) AS completed_orders,
             ${hasTotalAmount ? 'COALESCE(SUM(o.total_amount), 0)' : '0'} AS total_revenue
           FROM orders o
           WHERE o.tenant_id = ?
             AND o.status IN ${COMPLETED_STATUSES_SQL}
             AND o.created_at >= ?
             AND o.created_at <= ?
           GROUP BY grp_key
           ORDER BY grp_key ASC`
        ).bind(tenantId, startUtcIso, endUtcIso).all<{
          grp_key: string;
          completed_orders: number;
          total_revenue: number;
        }>();
        breakdown = (res.results || []).map((r) => ({
          key: String(r.grp_key || ''),
          label: String(r.grp_key || ''),
          completedOrders: Number(r.completed_orders) || 0,
          totalRevenue: Number(r.total_revenue) || 0,
        }));
      } else if (groupBy === 'channel' && (await hasDbColumn(db, 'orders', 'channel_label'))) {
        const res = await db.prepare(
          `SELECT
             COALESCE(o.channel_id, 'direct') AS grp_key,
             COALESCE(NULLIF(TRIM(o.channel_label), ''), '一般點餐') AS grp_label,
             COUNT(DISTINCT o.key) AS completed_orders,
             ${hasTotalAmount ? 'COALESCE(SUM(o.total_amount), 0)' : '0'} AS total_revenue
           FROM orders o
           WHERE o.tenant_id = ?
             AND o.status IN ${COMPLETED_STATUSES_SQL}
             AND o.created_at >= ?
             AND o.created_at <= ?
           GROUP BY grp_key, grp_label
           ORDER BY total_revenue DESC, completed_orders DESC`
        ).bind(tenantId, startUtcIso, endUtcIso).all<{
          grp_key: string;
          grp_label: string;
          completed_orders: number;
          total_revenue: number;
        }>();
        breakdown = (res.results || []).map((r) => ({
          key: String(r.grp_key || 'direct'),
          label: String(r.grp_label || '一般點餐'),
          completedOrders: Number(r.completed_orders) || 0,
          totalRevenue: Number(r.total_revenue) || 0,
        }));
      } else if (groupBy === 'dining_option' && (await hasDbColumn(db, 'orders', 'dining_option'))) {
        const res = await db.prepare(
          `SELECT
             COALESCE(NULLIF(TRIM(o.dining_option), ''), 'takeaway') AS grp_key,
             COUNT(DISTINCT o.key) AS completed_orders,
             ${hasTotalAmount ? 'COALESCE(SUM(o.total_amount), 0)' : '0'} AS total_revenue
           FROM orders o
           WHERE o.tenant_id = ?
             AND o.status IN ${COMPLETED_STATUSES_SQL}
             AND o.created_at >= ?
             AND o.created_at <= ?
           GROUP BY grp_key
           ORDER BY total_revenue DESC, completed_orders DESC`
        ).bind(tenantId, startUtcIso, endUtcIso).all<{
          grp_key: string;
          completed_orders: number;
          total_revenue: number;
        }>();
        breakdown = (res.results || []).map((r) => ({
          key: String(r.grp_key || 'takeaway'),
          label: String(r.grp_key || 'takeaway'),
          completedOrders: Number(r.completed_orders) || 0,
          totalRevenue: Number(r.total_revenue) || 0,
        }));
      }

      return {
        totalRevenue,
        completedOrders,
        cancelledOrders,
        cancelRatePct,
        avgOrderValue,
        ...(breakdown ? { breakdown } : {}),
      };
    },

    async getHourlyTraffic(
      tenantId: string,
      startUtcIso: string,
      endUtcIso: string
    ): Promise<HourlyTrafficResult> {
      const hasTotalAmount = await hasDbColumn(db, 'orders', 'total_amount');
      const res = await db.prepare(
        `SELECT
           CAST(strftime('%H', datetime(o.created_at, '+8 hours')) AS INTEGER) AS hour_of_day,
           COUNT(DISTINCT o.key) AS completed_orders,
           ${hasTotalAmount ? 'COALESCE(SUM(o.total_amount), 0)' : '0'} AS total_revenue
         FROM orders o
         WHERE o.tenant_id = ?
           AND o.status IN ${COMPLETED_STATUSES_SQL}
           AND o.created_at >= ?
           AND o.created_at <= ?
         GROUP BY hour_of_day
         ORDER BY hour_of_day ASC`
      ).bind(tenantId, startUtcIso, endUtcIso).all<{
        hour_of_day: number;
        completed_orders: number;
        total_revenue: number;
      }>();

      const hourlySeries: HourlyTrafficRow[] = (res.results || []).map((r) => ({
        hour: Number(r.hour_of_day) || 0,
        completedOrders: Number(r.completed_orders) || 0,
        totalRevenue: Number(r.total_revenue) || 0,
      }));

      const byBusy = [...hourlySeries].sort(
        (a, b) => b.completedOrders - a.completedOrders || b.totalRevenue - a.totalRevenue || a.hour - b.hour
      );
      const peakHours = byBusy.slice(0, 3);
      const quietHours = [...byBusy].reverse().slice(0, 3);

      return {
        hourlySeries,
        peakHours,
        quietHours,
      };
    },

    async getPaymentBreakdown(
      tenantId: string,
      startUtcIso: string,
      endUtcIso: string
    ): Promise<PaymentBreakdownResult> {
      const summary = await this.getSalesSummary(tenantId, startUtcIso, endUtcIso, 'none');
      const totalOrders = summary.completedOrders;
      const totalAmount = summary.totalRevenue;

      let linePayOrders = 0;
      let linePayAmount = 0;
      try {
        const payRow = await db.prepare(
          `SELECT
             COUNT(DISTINCT p.order_key) AS paid_orders,
             COALESCE(SUM(p.amount), 0) AS paid_amount
           FROM payments p
           JOIN orders o ON p.order_key = o.key AND p.tenant_id = o.tenant_id
           WHERE p.tenant_id = ?
             AND p.status = 'PAID'
             AND o.status IN ${COMPLETED_STATUSES_SQL}
             AND o.created_at >= ?
             AND o.created_at <= ?`
        ).bind(tenantId, startUtcIso, endUtcIso).first<{
          paid_orders: number;
          paid_amount: number;
        }>();
        linePayOrders = Math.min(totalOrders, Number(payRow?.paid_orders) || 0);
        linePayAmount = Math.min(totalAmount, Number(payRow?.paid_amount) || 0);
      } catch (err) {
        if (!String(err).includes('no such table')) {
          throw err;
        }
      }

      const cashOrders = Math.max(0, totalOrders - linePayOrders);
      const cashAmount = Math.max(0, totalAmount - linePayAmount);
      const methods: PaymentBreakdownRow[] = [];

      if (linePayOrders > 0 || linePayAmount > 0) {
        methods.push({
          method: 'line_pay',
          orderCount: linePayOrders,
          totalAmount: linePayAmount,
          sharePct: totalAmount > 0 ? roundOneDecimal((linePayAmount / totalAmount) * 100) : 0,
        });
      }
      if (cashOrders > 0 || cashAmount > 0 || methods.length === 0) {
        methods.push({
          method: 'cash_or_other',
          orderCount: cashOrders,
          totalAmount: cashAmount,
          sharePct: totalAmount > 0 ? roundOneDecimal((cashAmount / totalAmount) * 100) : 0,
        });
      }

      methods.sort((a, b) => b.totalAmount - a.totalAmount || b.orderCount - a.orderCount);
      return {
        totalAmount,
        totalOrders,
        methods,
      };
    }
  };
}
