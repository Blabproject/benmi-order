import { useEffect, useRef, useState } from 'react';
import type { CancellationRequestDto } from '@shared/contracts/api';
import { translatePos, type PosLocale, type PosTranslationKey } from '@shared/i18n/pos-dictionary';
import { Button } from '@shared/ui/button';
import { resolveSymbol } from '../core/runtime-helpers';
import { usePosSessionStore } from '../stores/pos-session-store';
import {
  acknowledgeTechnicalAlert,
  closeCancellationRequests,
  resolveCancellation,
  resolveCancellationTone,
  retryCancellationNotification,
  selectCancellationRequest,
  useCancellationSnapshot,
  type CancellationDecision,
} from './cancellations-store';

function formatOrderCode(raw: string): string {
  const orderCode = resolveSymbol<{ format?: (value: string) => string }>('OrderCode');
  const formatted = orderCode?.format ? orderCode.format(raw) : raw;
  return String(formatted || raw).replace(/^#+/, '');
}

function formatEventTime(ts: number, locale: PosLocale): string {
  try {
    return new Date(ts).toLocaleString(locale === 'vi' ? 'vi-VN' : 'zh-TW');
  } catch {
    return String(ts);
  }
}

function formatPickupDisplay(raw: string): string {
  const value = String(raw || '').trim();
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/);
  if (match) {
    return `${match[4]} · ${match[3]}/${match[2]}`;
  }
  return value;
}

function formatMessageTime(ts: number, locale: PosLocale): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) {
    return String(ts);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const diffMs = Date.now() - ts;
  if (!Number.isFinite(diffMs) || diffMs < 0) {
    return `${hhmm} · ${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
  }
  const diffMinutes = Math.floor(diffMs / 60000);
  if (diffMinutes < 1) {
    return `${hhmm} · ${translatePos(locale, 'cancelJustNow')}`;
  }
  if (diffMinutes < 60) {
    return `${hhmm} · ${translatePos(locale, 'cancelMinutesAgo', { count: diffMinutes })}`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${hhmm} · ${translatePos(locale, 'cancelHoursAgo', { count: diffHours })}`;
  }
  return `${hhmm} · ${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

function countOrderItems(content: string): number {
  const helper = resolveSymbol<(text: string) => number>('countItemsFromContent');
  if (typeof helper === 'function') {
    const counted = helper(content);
    if (Number.isFinite(counted) && counted > 0) return counted;
  }
  const lines = String(content || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^\[[^\]]+\]$/.test(line));
  let total = 0;
  for (const line of lines) {
    const qtyMatch = line.match(/^(\d+)\s*(?:份\s*[x×]|phần\s*[×x]|[x×])\s*/i);
    total += qtyMatch ? Number(qtyMatch[1]) : 1;
  }
  return total;
}

function UndoReturnIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="9 14 4 9 9 4" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
  );
}

function BackArrowIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 12H5" />
      <path d="M12 19l-7-7 7-7" />
    </svg>
  );
}

function localizeOrderContent(content: string, locale: PosLocale): string {
  if (!content || locale !== 'vi') return content;
  return content
    .replace(/\[第(\d+)輪\]/g, '[Lượt $1]')
    .replace(/(\d+)\s*份\s*x/g, '$1 phần ×');
}

function resolveBadgeKey(req: CancellationRequestDto): PosTranslationKey {
  if (req.customer_withdrew) return 'cancelWithdrew';
  if (req.clarity === 'clear') return 'cancelClear';
  if (req.clarity === 'unavailable') return 'cancelUnclassified';
  return 'cancelReview';
}

function resolveOrderStateKey(status: string): PosTranslationKey {
  const map: Record<string, PosTranslationKey> = {
    NEW: 'cancelOrderNew',
    ACCEPTED: 'cancelOrderAccepted',
    DONE: 'cancelOrderReady',
    WAITING_CUSTOMER_CHANGE: 'cancelOrderWaiting',
    WAITING_CUSTOMER_REJECT: 'cancelOrderWaiting',
    REJECTED: 'cancelOrderCancelled',
    FORCE_REJECT: 'cancelOrderCancelled',
    PICKED_UP: 'cancelOrderPicked',
    PAID: 'cancelOrderPaid',
  };
  return map[status] || 'cancelOrderWaiting';
}

function resolveStatusKey(status: string): PosTranslationKey {
  const map: Record<string, PosTranslationKey> = {
    APPROVED: 'cancelStatusAPPROVED',
    DECLINED: 'cancelStatusDECLINED',
    DISMISSED: 'cancelStatusDISMISSED',
    SUPERSEDED: 'cancelStatusSUPERSEDED',
  };
  return map[status] || 'cancelStatusSUPERSEDED';
}

function latestMessagePreview(req: CancellationRequestDto, locale: PosLocale): string {
  const msgs = Array.isArray(req.messages) ? req.messages : [];
  if (!msgs.length) return '';
  const last = msgs[msgs.length - 1];
  if (!last) return '';
  if (last.unsent) return translatePos(locale, 'cancelUnsent');
  return last.message_text || translatePos(locale, 'cancelRemoved');
}

export function CancellationModal() {
  const snapshot = useCancellationSnapshot();
  const locale = usePosSessionStore((s) => s.locale);
  const [reasonsById, setReasonsById] = useState<Record<string, string>>({});
  const [ackedFailedIds, setAckedFailedIds] = useState<Set<string>>(() => new Set());
  const [pendingAction, setPendingAction] = useState<'APPROVE' | 'DECLINE' | null>(null);
  const reasonInputRef = useRef<HTMLTextAreaElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const tr = (key: PosTranslationKey, params?: Record<string, string | number>) =>
    translatePos(locale, key, params);

  useEffect(() => {
    setPendingAction(null);
  }, [snapshot.selectedId, snapshot.modalOpen]);

  useEffect(() => {
    if (pendingAction === 'DECLINE') {
      queueMicrotask(() => {
        reasonInputRef.current?.focus();
      });
    }
  }, [pendingAction]);

  useEffect(() => {
    if (snapshot.modalOpen) {
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }
      queueMicrotask(() => {
        closeButtonRef.current?.focus();
      });
    } else if (previousFocusRef.current?.isConnected) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [snapshot.modalOpen]);

  useEffect(() => {
    if (!snapshot.modalOpen || typeof document === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCancellationRequests();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [snapshot.modalOpen]);

  const selectedRequest = snapshot.selectedId
    ? snapshot.requests.find((r) => r.id === snapshot.selectedId) || null
    : null;

  useEffect(() => {
    if (selectedRequest && selectedRequest.status !== 'PENDING') {
      setPendingAction(null);
    }
  }, [selectedRequest?.status]);

  const listRows = snapshot.requests.filter(
    (r) => r.status === 'PENDING' || r.notification_status === 'failed'
  );

  const latestOrders = resolveSymbol<Array<{ key: string; content?: string }>>('latestOrders');
  const liveOrder = selectedRequest
    ? latestOrders?.find((o) => o.key === selectedRequest.order_key) || null
    : null;
  const orderContent = liveOrder?.content || selectedRequest?.order_content || '';
  const itemCount = countOrderItems(orderContent);
  const orderedMessages = selectedRequest && Array.isArray(selectedRequest.messages)
    ? [...selectedRequest.messages].reverse()
    : [];

  const currentReason = selectedRequest ? reasonsById[selectedRequest.id] || '' : '';

  const quickReasonKeys: PosTranslationKey[] = [
    'cancelQuickReasonDone',
    'cancelQuickReasonCooking',
    'cancelQuickReasonDelivered',
  ];

  const handleDecision = async (
    decision: CancellationDecision,
    options: { skipConfirm?: boolean } = {}
  ) => {
    if (!selectedRequest) return;
    const ok = await resolveCancellation(selectedRequest.id, decision, currentReason, options);
    if (ok) {
      setPendingAction(null);
    } else if (decision === 'DECLINED' && !currentReason.trim()) {
      reasonInputRef.current?.focus();
    }
  };

  return (
    <div
      id="cancellationModal"
      className="modal cancellation-overlay"
      data-react-managed-modal="true"
      style={{ display: snapshot.modalOpen ? 'flex' : 'none' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancellation-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) closeCancellationRequests();
      }}
    >
      {snapshot.modalOpen ? (
        <div className="cancel-dialog">
          <div className="cancel-dialog-header">
            <div className="cancel-dialog-title-group">
              {selectedRequest && listRows.length > 1 && (
                <Button
                  type="button"
                  className="btn btn-ghost cancel-back-btn"
                  id="cancellation-back"
                  aria-label={tr('cancelBack')}
                  title={tr('cancelBack')}
                  disabled={snapshot.busy}
                  onClick={() => selectCancellationRequest(null)}
                >
                  <BackArrowIcon />
                </Button>
              )}
              <h2 id="cancellation-title">{tr('cancelTitle')}</h2>
              {selectedRequest && (
                <span className="cancel-dialog-order-code">
                  #{formatOrderCode(selectedRequest.display_key || selectedRequest.order_key)}
                </span>
              )}
            </div>
            <Button
              ref={closeButtonRef}
              type="button"
              className="btn cancel-close-btn"
              id="cancellation-close"
              disabled={snapshot.busy}
              onClick={() => closeCancellationRequests()}
            >
              {tr('cancelClose')}
            </Button>
          </div>

          <div
            className={`cancel-dialog-body${selectedRequest ? ' is-detail' : ''}`}
            id="cancellation-body"
          >
            {!selectedRequest ? (
              listRows.length > 0 || snapshot.technicalAlerts.length > 0 ? (
                <>
                  {listRows.length > 0 && (
                    <div className="cancel-request-list">
                      {listRows.map((r) => {
                        const preview = latestMessagePreview(r, locale);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            className="cancel-request-row"
                            data-cancel-request={r.id}
                            onClick={() => selectCancellationRequest(r.id)}
                          >
                            <div className="cancel-request-row-main">
                              <span>
                                <strong>#{formatOrderCode(r.display_key || r.order_key)}</strong> ·{' '}
                                {r.customer_name}
                              </span>
                              {preview && <span className="cancel-request-preview">{preview}</span>}
                            </div>
                            <div className="cancel-request-row-meta">
                              <span
                                className={`cancel-row-status${
                                  r.status === 'PENDING' ? ` cancel-tone-${resolveCancellationTone(r)}` : ''
                                }`}
                              >
                                {r.status === 'PENDING'
                                  ? tr(resolveBadgeKey(r))
                                  : tr('cancelSendFailed')}
                              </span>
                              <span>{formatEventTime(r.created_at, locale)}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {snapshot.technicalAlerts.map((alert) => {
                    const failed = ackedFailedIds.has(alert.id);
                    return (
                      <article key={alert.id} className="cancel-technical-alert">
                        <p>{tr('cancelTechnicalMessage')}</p>
                        <p>
                          #{formatOrderCode(alert.display_key || alert.order_key)} ·{' '}
                          {formatEventTime(alert.created_at, locale)}
                        </p>
                        <Button
                          type="button"
                          className="btn"
                          data-cancel-alert={alert.id}
                          onClick={async () => {
                            const ok = await acknowledgeTechnicalAlert(alert.id);
                            if (!ok) {
                              setAckedFailedIds((prev) => new Set(prev).add(alert.id));
                            }
                          }}
                        >
                          {failed ? tr('cancelRetryAction') : tr('cancelAcknowledge')}
                        </Button>
                        {failed && (
                          <p className="cancel-error" role="alert">
                            {tr('cancelFailed')}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </>
              ) : (
                <p>{tr('cancelEmpty')}</p>
              )
            ) : (
              <div className="cancel-detail-grid">
                <section className="cancel-order-context">
                  <div className="cancel-customer-name">{selectedRequest.customer_name}</div>
                  <dl className="cancel-order-meta">
                    <dt>{tr('cancelOrderState')}</dt>
                    <dd>{tr(resolveOrderStateKey(selectedRequest.order_status))}</dd>
                    <dt>{tr('cancelPickup')}</dt>
                    <dd>{formatPickupDisplay(selectedRequest.pickup_time)}</dd>
                    <dt>{tr('cancelTotal')}</dt>
                    <dd>${Number(selectedRequest.total_amount || 0).toLocaleString()}</dd>
                  </dl>
                  <div className="cancel-order-items-card">
                    {itemCount > 0 && (
                      <div className="cancel-items-count">
                        {tr('cancelItemCount', { count: itemCount })}
                      </div>
                    )}
                    <div className="cancel-order-scroll">
                      <pre className="cancel-order-content">
                        {localizeOrderContent(orderContent, locale)}
                      </pre>
                    </div>
                  </div>
                  {Boolean(selectedRequest.selected_latest) && (
                    <p className="cancel-latest-note">{tr('cancelLatest')}</p>
                  )}
                </section>

                <section className="cancel-decision-panel">
                  <div className="cancel-intent-block">
                    {selectedRequest.status === 'PENDING' ? (
                      selectedRequest.customer_withdrew ? (
                        <>
                          <div className="cancel-intent-title cancel-tone-withdrew">
                            <UndoReturnIcon />
                            <span>{tr('cancelWithdrew')}</span>
                          </div>
                          <p className="cancel-intent-desc">{tr('cancelWithdrewHint')}</p>
                        </>
                      ) : (
                        <div
                          className={`cancel-intent-title cancel-tone-${resolveCancellationTone(selectedRequest)}`}
                        >
                          {tr(resolveBadgeKey(selectedRequest))}
                        </div>
                      )
                    ) : (
                      <>
                        <div className="cancel-intent-title">
                          {tr(resolveStatusKey(selectedRequest.status))}
                        </div>
                        {selectedRequest.resolution_reason ? (
                          <p className="cancel-intent-desc">{selectedRequest.resolution_reason}</p>
                        ) : null}
                        <p className="cancel-intent-desc" role="status">
                          {tr(
                            selectedRequest.notification_status === 'sent'
                              ? 'cancelSent'
                              : selectedRequest.notification_status === 'failed'
                                ? 'cancelSendFailed'
                                : selectedRequest.status === 'DISMISSED' ||
                                    selectedRequest.status === 'SUPERSEDED'
                                  ? 'cancelNoSend'
                                  : 'cancelSending'
                          )}
                        </p>
                        {selectedRequest.notification_status === 'failed' && (
                          <Button
                            type="button"
                            className="btn cancel-retry-btn"
                            id="cancellation-retry"
                            disabled={snapshot.busy}
                            onClick={() => void retryCancellationNotification(selectedRequest.id)}
                          >
                            {tr('cancelRetry')}
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                  {snapshot.changedNotice && (
                    <p className="cancel-update-note" role="status">
                      {tr('cancelChanged')}
                    </p>
                  )}

                  <h4 className="cancel-messages-heading">{tr('cancelMessagesHeading')}</h4>
                  <div className="cancel-message-list">
                    {orderedMessages.map((m, idx) => {
                      const isLatest = idx === 0;
                      return (
                        <article
                          key={m.message_id || `${m.event_at}-${idx}`}
                          className={isLatest ? 'is-latest' : undefined}
                        >
                          <p>
                            {m.unsent
                              ? tr('cancelUnsent')
                              : m.message_text || tr('cancelRemoved')}
                          </p>
                          <div className="cancel-message-meta">
                            <time>{formatMessageTime(m.event_at, locale)}</time>
                            {isLatest && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="cancel-latest-tag">{tr('cancelLatestTag')}</span>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {snapshot.error ? (
                    <div id="cancellation-error" className="cancel-error" role="alert">
                      {snapshot.error}
                    </div>
                  ) : null}

                  {selectedRequest.status === 'PENDING' && pendingAction === 'DECLINE' ? (
                    <div className="cancel-decline-panel">
                      <div className="cancel-quick-reasons">
                        {quickReasonKeys.map((key) => {
                          const text = tr(key);
                          return (
                            <button
                              key={key}
                              type="button"
                              className="cancel-quick-chip"
                              disabled={snapshot.busy}
                              onClick={() => {
                                setReasonsById((prev) => ({
                                  ...prev,
                                  [selectedRequest.id]: text,
                                }));
                                reasonInputRef.current?.focus();
                              }}
                            >
                              {text}
                            </button>
                          );
                        })}
                      </div>
                      <label htmlFor="cancellation-reason">{tr('cancelReason')}</label>
                      <textarea
                        ref={reasonInputRef}
                        id="cancellation-reason"
                        aria-required="true"
                        placeholder={tr('cancelReasonPlaceholder')}
                        maxLength={500}
                        rows={3}
                        value={currentReason}
                        disabled={snapshot.busy}
                        onChange={(e) => {
                          const val = e.target.value;
                          setReasonsById((prev) => ({ ...prev, [selectedRequest.id]: val }));
                        }}
                      />
                      <div className="cancel-char-count">{currentReason.length}/500</div>
                    </div>
                  ) : null}
                </section>
              </div>
            )}
          </div>

          {selectedRequest?.status === 'PENDING' ? (
            <div className="cancel-dialog-actions" id="cancellation-actions">
              {pendingAction === 'APPROVE' ? (
                <div className="cancel-decision-actions cancel-inline-confirm">
                  <p className="cancel-inline-confirm-text">
                    {tr('cancelConfirm', {
                      order: formatOrderCode(selectedRequest.display_key || selectedRequest.order_key),
                    })}
                  </p>
                  <Button
                    type="button"
                    className="btn cancel-decline"
                    disabled={snapshot.busy}
                    onClick={() => setPendingAction(null)}
                  >
                    {tr('cancelStepBack')}
                  </Button>
                  <Button
                    type="button"
                    className="btn cancel-approve"
                    data-cancel-confirm="APPROVED"
                    disabled={snapshot.busy}
                    onClick={() => void handleDecision('APPROVED', { skipConfirm: true })}
                  >
                    {tr('cancelApproveConfirmBtn')}
                  </Button>
                </div>
              ) : pendingAction === 'DECLINE' ? (
                <div className="cancel-decision-actions">
                  <Button
                    type="button"
                    className="btn cancel-decline"
                    disabled={snapshot.busy}
                    onClick={() => setPendingAction(null)}
                  >
                    {tr('cancelStepBack')}
                  </Button>
                  <Button
                    type="button"
                    className="btn cancel-decline-submit"
                    data-cancel-confirm="DECLINED"
                    disabled={snapshot.busy}
                    onClick={() => void handleDecision('DECLINED')}
                  >
                    {tr('cancelDeclineConfirmBtn')}
                  </Button>
                </div>
              ) : (
                <div className="cancel-decision-actions">
                  <Button
                    type="button"
                    className="btn cancel-decline"
                    data-cancel-decision="DECLINED"
                    disabled={snapshot.busy}
                    onClick={() => setPendingAction('DECLINE')}
                  >
                    {tr('cancelDecline')}
                  </Button>
                  <Button
                    type="button"
                    className="btn cancel-approve"
                    data-cancel-decision="APPROVED"
                    disabled={snapshot.busy}
                    onClick={() => setPendingAction('APPROVE')}
                  >
                    {tr('cancelApprove')}
                  </Button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
