import { useEffect, useRef, useState } from 'react';
import type {
  AnalyticsChatActionResponseDto,
  AnalyticsChatHighlightDto,
  AnalyticsChatResponseDto,
  PendingStockActionDto,
} from '@shared/contracts/api';
import { translatePos, type PosLocale, type PosTranslationKey } from '@shared/i18n/pos-dictionary';
import { AlertTriangleIcon, CloseIcon, SendIcon, SparklesIcon } from '@shared/ui/PosIcons';

export interface PosAnalyticsChatDrawerProps {
  open: boolean;
  locale: PosLocale;
  tenantId: string;
  workerBase: string;
  fetcher: typeof fetch;
  onClose: () => void;
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  highlights?: AnalyticsChatHighlightDto[];
  pendingAction?: PendingStockActionDto | null;
}

function triggerPosMenuRefresh(): void {
  try {
    const w = window as unknown as {
      loadMenuData?: () => unknown;
      fetchMenuData?: () => unknown;
    };
    if (typeof w.loadMenuData === 'function') void w.loadMenuData();
    else if (typeof w.fetchMenuData === 'function') void w.fetchMenuData();
  } catch {
    // Ignore when running outside full legacy POS shell
  }
}

const PROMPT_KEYS: readonly PosTranslationKey[] = [
  'analyticsChatPromptToday',
  'analyticsChatPromptTopItems',
  'analyticsChatPromptCompare',
  'analyticsChatPromptPeakHours',
];

function createSessionId(): string {
  return `pos_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Tablet-first slide-over drawer for the canary Owner Analytics AI Chatbot. */
export function PosAnalyticsChatDrawer({
  open,
  locale,
  tenantId,
  workerBase,
  fetcher,
  onClose,
}: PosAnalyticsChatDrawerProps) {
  const t = (key: PosTranslationKey, params?: Record<string, string | number>) => translatePos(locale, key, params);

  const [sessionId, setSessionId] = useState<string>(() => createSessionId());
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedIdsByAction, setSelectedIdsByAction] = useState<Record<string, string[]>>({});
  const [durationByAction, setDurationByAction] = useState<
    Record<string, 'today' | 'indefinite' | 'multiple_days'>
  >({});
  const [highAckByAction, setHighAckByAction] = useState<Record<string, boolean>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  if (!open) return null;

  async function sendQuestion(rawText: string): Promise<void> {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    const userItem: ChatItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
    };

    setMessages((prev) => [...prev, userItem]);
    setInput('');
    setErrorMsg(null);
    setLoading(true);

    try {
      const res = await fetcher(
        `${workerBase}/api/analytics/chat?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Tenant-ID': tenantId,
          },
          body: JSON.stringify({
            session_id: sessionId,
            message: trimmed,
            locale,
          }),
        }
      );

      const payload = (await res.json().catch(() => ({}))) as AnalyticsChatResponseDto;
      if (!res.ok || !payload.ok || !payload.reply) {
        throw new Error(payload.message || payload.error || `HTTP ${res.status}`);
      }

      const pendingAction = payload.pending_action ?? null;
      if (pendingAction?.action_id) {
        setSelectedIdsByAction((prev) => ({
          ...prev,
          [pendingAction.action_id]: pendingAction.items
            .filter((item) => item.default_selected)
            .map((item) => item.item_id),
        }));
        setDurationByAction((prev) => ({
          ...prev,
          [pendingAction.action_id]: pendingAction.duration || 'today',
        }));
        setHighAckByAction((prev) => ({
          ...prev,
          [pendingAction.action_id]: false,
        }));
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: payload.reply || '',
          highlights: Array.isArray(payload.highlights) ? payload.highlights : undefined,
          pendingAction,
        },
      ]);
    } catch (err) {
      console.error('[analytics-chat] request failed:', err);
      setErrorMsg(t('analyticsChatError'));
    } finally {
      setLoading(false);
    }
  }

  async function handleStockAction(
    msgId: string,
    action: PendingStockActionDto,
    op: 'confirm' | 'cancel' | 'undo'
  ): Promise<void> {
    if (actionBusyId) return;
    setErrorMsg(null);
    setActionBusyId(action.action_id);

    try {
      const selectedIds =
        selectedIdsByAction[action.action_id] ??
        action.items.filter((i) => i.default_selected).map((i) => i.item_id);
      const chosenDuration = durationByAction[action.action_id] ?? action.duration ?? 'today';
      const highAck = Boolean(highAckByAction[action.action_id]);

      const res = await fetcher(
        `${workerBase}/api/analytics/chat/actions/${encodeURIComponent(action.action_id)}/${op}?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Tenant-ID': tenantId,
          },
          body:
            op === 'confirm'
              ? JSON.stringify({
                  selected_item_ids: selectedIds,
                  duration: chosenDuration,
                  until_date: action.until_date ?? null,
                  acknowledge_high_impact: highAck,
                })
              : '{}',
        }
      );

      const data = (await res.json().catch(() => ({}))) as AnalyticsChatActionResponseDto;
      if (!res.ok || !data.ok) {
        if (data.pending_action) {
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, pendingAction: data.pending_action } : m))
          );
        }
        throw new Error(data.message || data.error || `HTTP ${res.status}`);
      }

      const nextStatus =
        data.status || (op === 'confirm' ? 'confirmed' : op === 'cancel' ? 'cancelled' : 'undone');
      const nextAction: PendingStockActionDto = data.pending_action ?? {
        ...action,
        status: nextStatus,
        undo_expires_at: data.undo_expires_at ?? action.undo_expires_at ?? null,
      };

      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, pendingAction: nextAction } : m))
      );

      if (op === 'confirm' || op === 'undo') {
        triggerPosMenuRefresh();
      }
    } catch (err) {
      console.error('[analytics-chat] stock action failed:', op, err);
      setErrorMsg(t('analyticsChatError'));
    } finally {
      setActionBusyId(null);
    }
  }

  function handleToggleActionItem(actionId: string, itemId: string): void {
    setSelectedIdsByAction((prev) => {
      const current = new Set(prev[actionId] || []);
      if (current.has(itemId)) current.delete(itemId);
      else current.add(itemId);
      return { ...prev, [actionId]: Array.from(current) };
    });
  }

  function handleClear(): void {
    setMessages([]);
    setErrorMsg(null);
    setSelectedIdsByAction({});
    setDurationByAction({});
    setHighAckByAction({});
    setSessionId(createSessionId());
  }

  return (
    <div
      className="analytics-chat-backdrop"
      role="presentation"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <aside
        className="analytics-chat-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('analyticsChatTitle')}
        data-testid="analytics-chat-drawer"
      >
        <header className="analytics-chat-header">
          <div className="analytics-chat-title-wrap">
            <div className="analytics-chat-icon-badge">
              <SparklesIcon size={18} />
            </div>
            <div>
              <h3 className="analytics-chat-title">{t('analyticsChatTitle')}</h3>
              <p className="analytics-chat-sub">{t('analyticsChatSub')}</p>
            </div>
          </div>

          <div className="analytics-chat-header-actions">
            {messages.length > 0 && (
              <button
                type="button"
                className="analytics-chat-clear-btn"
                onClick={handleClear}
                disabled={loading}
              >
                {t('analyticsChatClear')}
              </button>
            )}
            <button
              type="button"
              className="analytics-chat-close-btn"
              onClick={onClose}
              aria-label={t('btnClose')}
            >
              <CloseIcon size={18} />
            </button>
          </div>
        </header>

        <div className="analytics-chat-body" ref={listRef}>
          {messages.length === 0 && (
            <div className="analytics-chat-empty-state">
              <p className="analytics-chat-empty-text">{t('analyticsChatEmpty')}</p>
              <div className="analytics-chat-chips">
                {PROMPT_KEYS.map((key) => {
                  const text = t(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      className="analytics-chat-chip"
                      onClick={() => void sendQuestion(text)}
                      disabled={loading}
                    >
                      {text}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={
                msg.role === 'user'
                  ? 'analytics-chat-msg analytics-chat-msg-user'
                  : 'analytics-chat-msg analytics-chat-msg-assistant'
              }
            >
              {msg.role === 'assistant' && msg.highlights && msg.highlights.length > 0 && (
                <div className="analytics-chat-highlights">
                  {msg.highlights.map((h, idx) => (
                    <div key={`${msg.id}_h_${idx}`} className="analytics-chat-highlight-card">
                      <div className="analytics-chat-highlight-label">{h.label}</div>
                      <div className="analytics-chat-highlight-value-row">
                        <span className="analytics-chat-highlight-value">{h.value}</span>
                        {h.delta && (
                          <span
                            className={
                              h.delta.startsWith('-')
                                ? 'analytics-chat-highlight-delta negative'
                                : 'analytics-chat-highlight-delta positive'
                            }
                          >
                            {h.delta}
                          </span>
                        )}
                      </div>
                      {h.sub && <div className="analytics-chat-highlight-sub">{h.sub}</div>}
                    </div>
                  ))}
                </div>
              )}
              <div className="analytics-chat-bubble">{msg.content}</div>
              {msg.role === 'assistant' && msg.pendingAction && (() => {
                const action = msg.pendingAction;
                const actionId = action.action_id;
                const isBusy = actionBusyId === actionId;
                const selectedIds =
                  selectedIdsByAction[actionId] ??
                  action.items.filter((i) => i.default_selected).map((i) => i.item_id);
                const selectedSet = new Set(selectedIds);
                const selectedCount = selectedIds.length;
                const currentDuration = durationByAction[actionId] ?? action.duration ?? 'today';
                const requiresHighImpactAck =
                  selectedCount >= 10 ||
                  (action.active_menu_total > 0 &&
                    selectedCount >= Math.ceil(action.active_menu_total * 0.5));
                const highAck = Boolean(highAckByAction[actionId]);
                const undoValid =
                  action.status === 'confirmed' &&
                  (!action.undo_expires_at || Date.parse(action.undo_expires_at) > Date.now());

                return (
                  <div
                    className="analytics-chat-action-card"
                    data-testid="analytics-stock-action-card"
                    data-action-status={action.status}
                  >
                    <div className="analytics-chat-action-head">
                      <span
                        className={
                          action.target_status === 'out_of_stock'
                            ? 'analytics-chat-action-badge out'
                            : 'analytics-chat-action-badge available'
                        }
                      >
                        {action.target_status === 'out_of_stock'
                          ? t('aiStockCardOutTitle')
                          : t('aiStockCardAvailableTitle')}
                      </span>
                      <span className="analytics-chat-action-count">
                        {t('aiStockCardSelectedCount', {
                          selected: selectedCount,
                          total: action.items.length,
                        })}
                      </span>
                    </div>

                    <div className="analytics-chat-action-items">
                      {action.items.map((item) => {
                        const checked = selectedSet.has(item.item_id);
                        return (
                          <label
                            key={item.item_id}
                            className={
                              checked
                                ? 'analytics-chat-action-item checked'
                                : 'analytics-chat-action-item'
                            }
                          >
                            <input
                              type="checkbox"
                              className="analytics-chat-action-checkbox"
                              checked={checked}
                              disabled={action.status !== 'pending' || isBusy}
                              onChange={() => handleToggleActionItem(actionId, item.item_id)}
                            />
                            <div className="analytics-chat-action-item-meta">
                              <span className="analytics-chat-action-item-name">{item.name}</span>
                              <span className="analytics-chat-action-item-cat">
                                <span>{item.category_name}</span>
                                {item.match_confidence === 'ambiguous' && (
                                  <span className="analytics-chat-tag-warn">
                                    {t('aiStockAmbiguousTag')}
                                  </span>
                                )}
                                {item.currently_out_of_stock && (
                                  <span className="analytics-chat-tag-muted">
                                    {t('aiStockAlreadyOutTag')}
                                  </span>
                                )}
                              </span>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    {action.status === 'pending' && action.target_status === 'out_of_stock' && (
                      <div className="analytics-chat-duration-group">
                        <button
                          type="button"
                          className={
                            currentDuration === 'today'
                              ? 'analytics-chat-duration-btn active'
                              : 'analytics-chat-duration-btn'
                          }
                          disabled={isBusy}
                          onClick={() =>
                            setDurationByAction((prev) => ({ ...prev, [actionId]: 'today' }))
                          }
                        >
                          {t('aiStockDurationToday')}
                        </button>
                        <button
                          type="button"
                          className={
                            currentDuration === 'indefinite'
                              ? 'analytics-chat-duration-btn active'
                              : 'analytics-chat-duration-btn'
                          }
                          disabled={isBusy}
                          onClick={() =>
                            setDurationByAction((prev) => ({ ...prev, [actionId]: 'indefinite' }))
                          }
                        >
                          {t('aiStockDurationIndefinite')}
                        </button>
                      </div>
                    )}

                    {action.status === 'pending' && requiresHighImpactAck && (
                      <div className="analytics-chat-high-impact">
                        <span>{t('aiStockHighImpactWarn', { count: selectedCount })}</span>
                        <label className="analytics-chat-high-impact-ack">
                          <input
                            type="checkbox"
                            className="analytics-chat-action-checkbox"
                            checked={highAck}
                            disabled={isBusy}
                            onChange={(ev) =>
                              setHighAckByAction((prev) => ({
                                ...prev,
                                [actionId]: ev.target.checked,
                              }))
                            }
                          />
                          <span>{t('aiStockHighImpactAck', { count: selectedCount })}</span>
                        </label>
                      </div>
                    )}

                    {action.status === 'pending' ? (
                      <div className="analytics-chat-action-buttons">
                        <button
                          type="button"
                          className="analytics-chat-cancel-btn"
                          disabled={isBusy}
                          onClick={() => void handleStockAction(msg.id, action, 'cancel')}
                        >
                          {t('aiStockCancelBtn')}
                        </button>
                        <button
                          type="button"
                          className="analytics-chat-confirm-btn"
                          disabled={
                            isBusy ||
                            selectedCount === 0 ||
                            (requiresHighImpactAck && !highAck)
                          }
                          onClick={() => void handleStockAction(msg.id, action, 'confirm')}
                        >
                          {t('aiStockConfirmBtn', { count: selectedCount })}
                        </button>
                      </div>
                    ) : action.status === 'confirmed' ? (
                      <>
                        <div className="analytics-chat-action-status confirmed">
                          {t('aiStockConfirmedStatus', { count: selectedCount })}
                        </div>
                        {undoValid && (
                          <button
                            type="button"
                            className="analytics-chat-undo-btn"
                            disabled={isBusy}
                            onClick={() => void handleStockAction(msg.id, action, 'undo')}
                          >
                            {t('aiStockUndoBtn')}
                          </button>
                        )}
                      </>
                    ) : (
                      <div className="analytics-chat-action-status">
                        {action.status === 'cancelled'
                          ? t('aiStockCancelledStatus')
                          : action.status === 'undone'
                            ? t('aiStockUndoneStatus', { count: selectedCount })
                            : t('aiStockExpiredStatus')}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          ))}

          {loading && (
            <div className="analytics-chat-msg analytics-chat-msg-assistant">
              <div className="analytics-chat-bubble analytics-chat-thinking">
                <span className="analytics-chat-spinner" />
                <span>{t('analyticsChatThinking')}</span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="analytics-chat-error" role="alert">
              <AlertTriangleIcon size={16} />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <form
          className="analytics-chat-footer"
          onSubmit={(ev) => {
            ev.preventDefault();
            void sendQuestion(input);
          }}
        >
          <input
            type="text"
            className="analytics-chat-input"
            value={input}
            onChange={(ev) => setInput(ev.target.value)}
            placeholder={t('analyticsChatPlaceholder')}
            maxLength={500}
            disabled={loading}
          />
          <button
            type="submit"
            className="analytics-chat-send-btn"
            disabled={loading || !input.trim()}
            aria-label={t('analyticsChatSend')}
          >
            <SendIcon size={17} />
            <span>{t('analyticsChatSend')}</span>
          </button>
        </form>
      </aside>
    </div>
  );
}
