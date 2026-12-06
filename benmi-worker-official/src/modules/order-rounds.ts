import type { Env } from '../types/env';
import type { DetailRound } from '../types/order-detail';
import { tenantHasFeature, type TenantContext } from '../types/tenant';
import { hasDbColumn, hasDbTable } from './operating-shifts';

export const DEFAULT_MAX_PENDING_ROUNDS = 5;
export const CHANNEL_ADD_ON_FEATURES: Record<string, string> = {
  takeaway: 'takeaway_add_ons',
  dine_in: 'dine_in_add_ons',
  delivery: 'delivery_add_ons',
};

export interface RoundPolicy {
  allowAddOn: boolean;
  allowedOrderStatuses: readonly string[];
  approvalMode: 'manual_after_accept';
  maxPendingRounds: number;
  allowAddOnAfterPayment: boolean;
}

export function resolveTenantRoundPolicy(
  tenant: TenantContext | null | undefined,
  diningOption: string | null | undefined
): RoundPolicy {
  const channel = diningOption || 'takeaway';
  const featureKey = CHANNEL_ADD_ON_FEATURES[channel];
  const featureEnabled = Boolean(
    tenant && (
      (featureKey && tenantHasFeature(tenant, featureKey))
      || (['takeaway', 'dine_in', 'delivery'].includes(channel) && tenantHasFeature(tenant, 'order_rounds_all'))
    )
  );
  const override = (tenant as { roundPolicies?: Record<string, { allowAddOn?: boolean; maxPendingRounds?: number }> } | null | undefined)
    ?.roundPolicies?.[channel];
  const allowAddOn = typeof override?.allowAddOn === 'boolean' ? override.allowAddOn : featureEnabled;
  const rawMax = Number(override?.maxPendingRounds);
  const maxPendingRounds = Number.isInteger(rawMax) && rawMax >= 1 && rawMax <= 20 ? rawMax : DEFAULT_MAX_PENDING_ROUNDS;
  return {
    allowAddOn,
    allowedOrderStatuses: ['NEW', 'ACCEPTED'],
    approvalMode: 'manual_after_accept',
    maxPendingRounds,
    allowAddOnAfterPayment: false,
  };
}

export function tenantSupportsAnyAddOn(tenant: TenantContext | null | undefined): boolean {
  if (!tenant) return false;
  return Object.keys(CHANNEL_ADD_ON_FEATURES).some(channel => resolveTenantRoundPolicy(tenant, channel).allowAddOn);
}

export const orderRoundsReady = (env: Env) => hasDbTable(env.DB, 'order_rounds');
export const addOnOwnerColumnReady = (env: Env) => hasDbColumn(env.DB, 'orders', 'add_on_owner');
export const orderItemsRoundIdReady = (env: Env) => hasDbColumn(env.DB, 'order_items', 'round_id');

export interface OrderRoundInsertParams {
  id: string;
  tenantId: string;
  orderKey: string;
  roundNumber: number | null;
  roundType: 'INITIAL' | 'ADD_ON' | 'STAFF_ADJUST';
  source: 'customer_liff' | 'table_qr' | 'staff_pos' | 'system';
  approvalState: 'AUTO_ACCEPTED' | 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
  kitchenState: 'WAITING_APPROVAL' | 'QUEUED' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED';
  printState: 'QUEUED' | 'CLAIMED' | 'SENT' | 'UNKNOWN' | null;
  roundTotal: number;
  operationId: string;
  requestHash: string;
  submittedRevision: number;
  decisionRevision?: number | null;
  inputJson: string;
  roundJson: string;
  reason?: string | null;
  createdBy?: string | null;
  createdAt: number;
  decidedAt?: number | null;
}

export function insertOrderRoundStatement(env: Env, params: OrderRoundInsertParams) {
  return env.DB.prepare(`INSERT INTO order_rounds (
      id, tenant_id, order_key, round_number, round_type, source,
      approval_state, kitchen_state, print_state, round_total,
      operation_id, request_hash, submitted_revision, decision_revision,
      input_json, round_json, reason, created_by, created_at, decided_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(
      params.id,
      params.tenantId,
      params.orderKey,
      params.roundNumber,
      params.roundType,
      params.source,
      params.approvalState,
      params.kitchenState,
      params.printState,
      params.roundTotal,
      params.operationId,
      params.requestHash,
      params.submittedRevision,
      params.decisionRevision ?? null,
      params.inputJson,
      params.roundJson,
      params.reason ?? null,
      params.createdBy ?? null,
      params.createdAt,
      params.decidedAt ?? null,
    );
}

export function initialOrderRoundStatement(
  env: Env,
  params: {
    id: string;
    tenantId: string;
    orderKey: string;
    round: DetailRound;
    inputJson: string;
    operationId: string;
    requestHash: string;
    createdBy?: string | null;
    createdAt: number;
    source?: 'customer_liff' | 'table_qr' | 'staff_pos' | 'system';
  }
) {
  return insertOrderRoundStatement(env, {
    id: params.id,
    tenantId: params.tenantId,
    orderKey: params.orderKey,
    roundNumber: params.round.roundNumber || 1,
    roundType: 'INITIAL',
    source: params.source || 'customer_liff',
    approvalState: 'AUTO_ACCEPTED',
    kitchenState: 'QUEUED',
    // Round 1 uses standard order acceptance printing, not add-on kitchen re-print queue.
    printState: null,
    roundTotal: params.round.total,
    operationId: params.operationId,
    requestHash: params.requestHash,
    submittedRevision: 0,
    decisionRevision: null,
    inputJson: params.inputJson,
    roundJson: JSON.stringify(params.round),
    createdBy: params.createdBy ?? null,
    createdAt: params.createdAt,
    decidedAt: params.createdAt,
  });
}

export function decideOrderRoundStatement(
  env: Env,
  params: {
    tenantId: string;
    orderKey: string;
    id: string;
    approvalState: 'ACCEPTED' | 'DECLINED';
    reason: string | null;
    decidedAt: number;
    decisionRevision: number;
    roundNumber: number | null;
    roundJson: string;
  }
) {
  return env.DB.prepare(`UPDATE order_rounds
    SET approval_state = ?, kitchen_state = ?, reason = ?, decided_at = ?, decision_revision = ?,
        round_number = ?, round_json = ?, print_state = ?
    WHERE tenant_id = ? AND order_key = ? AND id = ?`)
    .bind(
      params.approvalState,
      params.approvalState === 'ACCEPTED' ? 'QUEUED' : 'CANCELLED',
      params.reason,
      params.decidedAt,
      params.decisionRevision,
      params.roundNumber,
      params.roundJson,
      params.approvalState === 'ACCEPTED' ? 'QUEUED' : null,
      params.tenantId,
      params.orderKey,
      params.id,
    );
}
