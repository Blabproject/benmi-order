import { handleTakeawayPos } from './modules/takeaway-add-ons';
import { handleCustomerOrders } from './modules/customer-orders';
import { handlePaymentRoute, processPayments } from './modules/payments';
import { tenantIsDeleted } from './utils/tenant-lifecycle';
import { getOptionCatalog, saveOptionEntity } from './modules/option-groups';
import { handleMenuAiTranslate } from './modules/menu-ai-translate';
import { getModifierLibrary } from './modules/modifier-library';
import { Env } from './types/env';
import { corsHeaders, json } from './utils/http';
import { handleLineWebhook } from './modules/line';
import { createOrder, appendOrder, updateOrder, getOrders, getWaitingCount, getHistorySummary, getOrdersByDate, getHistoryAll, getOrderEditContext, modifyOrder } from './modules/orders';
import { getOrderDeliveryDetails } from './modules/order-delivery';
import { getConfig, updateConfig } from './modules/config';
import { getMenu, updateMenu, updateStockStatus, updateBundleRule, saveBundleProduct, getTenantId } from './modules/menu';
import { menuShifts, qrChannels } from './modules/menu-shifts';
import { updateMenuSchedule } from './modules/menu-schedule-settings';
import { handleAuth, handleAuthChange, handleCreateTempLink, handleVerifyTempLink } from './modules/auth';
import { handlePosSessionRoute, isProtectedPosRoute, requirePosSessionIfEnabled } from './modules/pos-session';
import { getImageList, getImage, updateImage, deleteImage } from './modules/image';
import { resolveTenantContext } from './modules/tenant';
import { handleLineWebhookProbe, LineRuntimeError } from './modules/line-runtime';
import { handleAdminRoute } from './modules/admin';
import { handleStaffRoute } from './modules/staff';
import { getTenantBootstrap } from './modules/bootstrap';
import { getItemAnalyticsReport } from './modules/reports';
import {
  handleAnalyticsChat,
  handleAnalyticsChatAction,
  handleAnalyticsChatQuota,
  handleAnalyticsChatSuggestions,
  handleAnalyticsChatTranscribe,
} from './modules/analytics-chat';
import { getMarketplaceTenants } from './modules/marketplace';
import { getExploreStores } from './modules/explore-stores';
import { getTableStatus } from './modules/tables';
import { requestOrderReceiptPush, processPendingOrderReceipts } from './modules/line-order-receipts';
import { recordLiffClientError } from './modules/line-client-telemetry';
import { recordCheckoutTelemetryEvent } from './modules/checkout-telemetry';
import {
  getCancellationRequests,
  acknowledgeCancellationAlert,
  resolveCancellationRequest,
  retryCancellationNotification,
  processCancellationQueue,
  recoverCancellations,
  type CancellationJob,
} from './modules/order-cancellations';
import { ORDER_EXPIRY_CRON, expirePastDayOrders } from './modules/order-expiry';

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (controller.cron === ORDER_EXPIRY_CRON) {
      ctx.waitUntil(expirePastDayOrders(env));
      return;
    }
    ctx.waitUntil(processPendingOrderReceipts(env));
    ctx.waitUntil(processPayments(env));
    ctx.waitUntil(recoverCancellations(env));
  },
  async queue(batch: MessageBatch<CancellationJob>, env: Env): Promise<void> {
    await processCancellationQueue(batch, env);
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      const path = url.pathname;

      if (request.method === "OPTIONS") {
        return new Response(null, { headers: corsHeaders() });
      }

      // 1. Admin API Routes
      if (path.startsWith("/api/admin")) {
        return handleAdminRoute(request, env, path);
      }

      if (request.method === 'GET' && (path === '/api/marketplace/stores' || path.startsWith('/api/marketplace/stores/'))) {
        return getExploreStores(request, env, path);
      }

      const webhookTenant = path.match(/^\/webhook\/([a-zA-Z0-9_-]+)(?:\/verify\/[a-f0-9-]{36})?$/);
      if (webhookTenant && await tenantIsDeleted(env.DB, webhookTenant[1])) return json({ error: 'TENANT_DELETED' }, 410, { 'Cache-Control': 'no-store' });
      // 2. LINE Webhook Routes
      if (request.method === "POST") {
        const probeMatch = path.match(/^\/webhook\/([a-zA-Z0-9_-]+)\/verify\/([a-f0-9-]{36})$/);
        if (probeMatch) return handleLineWebhookProbe(request, env, probeMatch[1], probeMatch[2]);
        // Legacy Webhook Path (/webhook or /) -> Fallback to "benmi" tenant
        if (path === "/webhook" || path === "/") {
          const tenantCtx = await resolveTenantContext("benmi", env);
          if (!tenantCtx) return json({ error: 'Unknown or inactive tenant' }, 404);
          return handleLineWebhook(request, env, ctx, tenantCtx);
        }

        // Path-Based Webhook Routing (/webhook/:tenantId)
        const webhookMatch = path.match(/^\/webhook\/([a-zA-Z0-9_-]+)$/);
        if (webhookMatch) {
          const tenantId = webhookMatch[1];
          const tenantCtx = await resolveTenantContext(tenantId, env);
          if (!tenantCtx) {
            return json({ error: `Unknown or inactive tenant: ${tenantId}` }, 404);
          }
          return handleLineWebhook(request, env, ctx, tenantCtx);
        }
      }

      // 3. Resolve Tenant Context for API Requests
      const tenantId = getTenantId(request);
      if (path.startsWith('/api/') && !['/api/health','/api/marketplace','/api/marketplace/tenants'].includes(path)
        && await tenantIsDeleted(env.DB, tenantId)) return json({ error: 'TENANT_DELETED' }, 410, { 'Cache-Control': 'no-store' });
      const tenantCtx = await resolveTenantContext(tenantId, env);

      if (path === '/api/customer/orders' || path.startsWith('/api/customer/orders/')) return handleCustomerOrders(request, env, tenantCtx);

      if (path === '/api/pos/takeaway-pair'
        || path.startsWith('/api/pos/takeaway-add-ons')
        || path.startsWith('/api/pos/order-rounds')
        || /^\/api\/pos\/orders\/[\w-]+\/(?:add-ons|rounds)\/(?:accept-all|[\w-]+)$/.test(path)) {
        return handleTakeawayPos(request, env, tenantCtx, path, ctx);
      }
      if (path.startsWith('/api/payments/')) return handlePaymentRoute(request, env, tenantCtx, path);

      // 3b. POS Web Login Session Routes
      if (path === '/api/pos/session') {
        return handlePosSessionRoute(request, env, path, tenantCtx);
      }

      // 4. Staff API Routes (strictly disallow Power User sessions)
      if (path.startsWith("/api/staff")) {
        if (!['/api/staff/capabilities', '/api/staff/session'].includes(path)) {
          const staffAuthError = await requirePosSessionIfEnabled(request, env, tenantCtx, { allowPowerUser: false });
          if (staffAuthError) return staffAuthError;
        }
        return handleStaffRoute(request, env, path, tenantCtx);
      }

      // 5. API Endpoints
      if (isProtectedPosRoute(request.method, path)) {
        const posAuthError = await requirePosSessionIfEnabled(request, env, tenantCtx, { allowPowerUser: true });
        if (posAuthError) return posAuthError;
      }
      if (request.method === "GET" && (path === "/api/table/status" || path === "/api/tables/status")) return getTableStatus(request, env, tenantCtx);
      if (request.method === "GET" && path === "/api/order-cancellation-requests") return getCancellationRequests(request, env, tenantCtx);
      const alertRoute = path.match(/^\/api\/order-cancellation-alerts\/([0-9a-f-]{36})\/acknowledge$/);
      if (request.method === "POST" && alertRoute) return acknowledgeCancellationAlert(request, env, tenantCtx, alertRoute[1]);
      const cancellationRoute = path.match(/^\/api\/order-cancellation-requests\/([0-9a-f-]{36})\/(resolve|retry-notification)$/);
      if (request.method === "POST" && cancellationRoute) {
        return cancellationRoute[2] === 'resolve'
          ? resolveCancellationRequest(request, env, tenantCtx, cancellationRoute[1])
          : retryCancellationNotification(request, env, tenantCtx, cancellationRoute[1]);
      }
      if (request.method === "POST" && path === "/api/line/order-receipt/push") return requestOrderReceiptPush(request, env, tenantCtx);
      if (request.method === "POST" && path === "/api/line/client-error") return recordLiffClientError(request, tenantCtx);
      if (request.method === "POST" && path === "/api/telemetry/checkout-event") return recordCheckoutTelemetryEvent(request, tenantCtx);
      if (request.method === "GET" && (path === "/api/marketplace/tenants" || path === "/api/marketplace")) return getMarketplaceTenants(request, env);
      if (request.method === "GET" && (path === "/api/tenant/bootstrap" || path === "/api/bootstrap")) return getTenantBootstrap(request, env);
      if (request.method === "GET" && (path === "/api/order/edit-context" || path === "/api/orders/edit-context")) return getOrderEditContext(request, env, tenantCtx);
      if (request.method === "POST" && (path === "/api/orders/modify" || path === "/api/modify")) return modifyOrder(request, env, ctx, tenantCtx);
      if (request.method === "POST" && path === "/api/create") return createOrder(request, env, ctx, tenantCtx);
      if (request.method === "POST" && (path === "/api/orders/append" || path === "/api/append")) return appendOrder(request, env, ctx, tenantCtx);
      if (request.method === "POST" && path === "/api/orders/auto-accept") return updateOrder(request, env, ctx, tenantCtx, true);
      if (request.method === "POST" && path === "/api/update") return updateOrder(request, env, ctx, tenantCtx);
      if (request.method === "GET" && path === "/api/orders/waiting-count") return getWaitingCount(request, env);
      if (request.method === "GET" && path === "/api/orders") return getOrders(request, env);
      if (request.method === "GET" && path === "/api/orders/delivery-details") return getOrderDeliveryDetails(request, env, tenantCtx);
      if (request.method === "GET" && path === "/api/orders/history-summary") return getHistorySummary(request, env);
      if (request.method === "GET" && path === "/api/orders/by-date") return getOrdersByDate(request, env);
      if (request.method === "GET" && path === "/api/orders/history-all") return getHistoryAll(request, env);
      if (request.method === "GET" && path === "/api/reports/items-analytics") return getItemAnalyticsReport(request, env, tenantCtx);
      if (request.method === "POST" && path === "/api/analytics/chat") return handleAnalyticsChat(request, env, tenantCtx);
      if (request.method === "POST" && path === "/api/analytics/chat/transcribe") return handleAnalyticsChatTranscribe(request, env, tenantCtx);
      if (request.method === "GET" && path === "/api/analytics/chat/suggestions") return handleAnalyticsChatSuggestions(request, env, tenantCtx);
      if (request.method === "GET" && path === "/api/analytics/chat/quota") return handleAnalyticsChatQuota(request, env, tenantCtx);
      const analyticsActionMatch =
        request.method === "POST"
          ? path.match(/^\/api\/analytics\/chat\/actions\/([^/]+)\/(confirm|cancel|undo)$/)
          : null;
      if (analyticsActionMatch) {
        return handleAnalyticsChatAction(
          request,
          env,
          tenantCtx,
          decodeURIComponent(analyticsActionMatch[1]),
          analyticsActionMatch[2] as 'confirm' | 'cancel' | 'undo'
        );
      }
      if (request.method === "GET" && path === "/api/config") return getConfig(request, env, tenantCtx);
      if (request.method === "POST" && path === "/api/config") return updateConfig(request, env, tenantCtx);
      if (request.method === "GET" && path === "/api/menu/options") return getOptionCatalog(request, env);
      if (request.method === "POST" && path === "/api/menu/product") return saveOptionEntity(request, env, 'product');
      if (request.method === "POST" && path === "/api/menu/option-group") return saveOptionEntity(request, env, 'group');
      if (request.method === "GET" && path === "/api/menu/modifier-library") return getModifierLibrary(request, env);
      if (request.method === "POST" && path === "/api/menu/ai-translate") return handleMenuAiTranslate(request, env, tenantCtx);
      if (request.method === "GET" && path === "/api/menu") return getMenu(request, env);
      if (request.method === "POST" && path === "/api/menu") return updateMenu(request, env);
      if (['GET', 'PUT'].includes(request.method) && path === '/api/menu/shifts') return menuShifts(request, env);
      if (['GET', 'POST', 'PUT', 'DELETE'].includes(request.method) && path === '/api/menu/qr-channels') return qrChannels(request, env);
      if (request.method === "PATCH" && path === "/api/menu/schedule") return updateMenuSchedule(request, env);
      if (request.method === "POST" && path === "/api/menu/stock-status") return updateStockStatus(request, env);
      if (request.method === "POST" && path === "/api/menu/bundle-rules") return updateBundleRule(request, env);
      if (request.method === "POST" && path === "/api/menu/bundles") return saveBundleProduct(request, env);
      if ((request.method === "GET" || request.method === "HEAD") && path === "/api/image_list") return getImageList(request, env);
      if ((request.method === "GET" || request.method === "HEAD") && path === "/api/image") return getImage(request, env, ctx);
      if (request.method === "POST" && path === "/api/image") return updateImage(request, env);
      if (request.method === "DELETE" && path === "/api/image") return deleteImage(request, env);
      if ((request.method === "POST" || request.method === "GET") && path === "/api/auth") return handleAuth(request, env, url, tenantCtx);
      if (request.method === "POST" && path === "/api/auth/change") return handleAuthChange(request, env, tenantCtx);
      if (request.method === "POST" && path === "/api/auth/templink") return handleCreateTempLink(request, env, tenantCtx);
      if (request.method === "GET" && path === "/api/auth/templink") return handleVerifyTempLink(request, env, tenantCtx);
      if (request.method === "GET" && path === "/api/health") {
        return json({
          status: "ok",
          service: "benmi-worker",
          commit: env.BUILD_COMMIT || null,
          environment: env.BUILD_ENVIRONMENT || null,
          dirty: env.BUILD_DIRTY !== "false",
          tenantId: tenantCtx?.tenantId || tenantId,
          timestamp: new Date().toISOString(),
        });
      }

      return new Response("Not Found", { status: 404, headers: corsHeaders() });
    } catch (err: any) {
      if (err instanceof LineRuntimeError) return json({ error: err.code }, err.status);
      if (String(err?.message).includes('CANCELLATION_PENDING')) return json({ error: 'Resolve cancellation request first', code: 'CANCELLATION_PENDING' }, 409);
      console.error("[Fatal API Error]", err);
      return json({ error: err.message || "Internal Server Error", stack: err.stack }, 500);
    }
  }
};
