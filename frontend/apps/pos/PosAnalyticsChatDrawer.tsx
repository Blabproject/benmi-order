import { useEffect, useRef, useState } from 'react';
import type { AnalyticsChatHighlightDto, AnalyticsChatResponseDto } from '@shared/contracts/api';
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

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: payload.reply || '',
          highlights: Array.isArray(payload.highlights) ? payload.highlights : undefined,
        },
      ]);
    } catch (err) {
      console.error('[analytics-chat] request failed:', err);
      setErrorMsg(t('analyticsChatError'));
    } finally {
      setLoading(false);
    }
  }

  function handleClear(): void {
    setMessages([]);
    setErrorMsg(null);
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
            </div>
          ))}

          {loading && (
            <div className="analytics-chat-msg analytics-chat-msg-assistant">
              <div className="analytics-chat-bubble analytics-chat-thinking">
                <span className="reports-spinner analytics-chat-spinner" />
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
