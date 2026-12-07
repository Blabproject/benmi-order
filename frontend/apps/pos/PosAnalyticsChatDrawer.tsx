import { useEffect, useId, useRef, useState } from 'react';
import type {
  AnalyticsChatActionResponseDto,
  AnalyticsChatHighlightDto,
  AnalyticsChatQuotaResponseDto,
  AnalyticsChatResponseDto,
  AnalyticsChatTranscribeResponseDto,
  PendingStockActionDto,
} from '@shared/contracts/api';
import { translatePos, type PosLocale, type PosTranslationKey } from '@shared/i18n/pos-dictionary';
import {
  AlertTriangleIcon,
  ArrowUpIcon,
  CloseIcon,
  MicIcon,
  SparklesIcon,
  SquareIcon,
} from '@shared/ui/PosIcons';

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
  'analyticsChatPromptStock',
  'analyticsChatPromptCapabilities',
];

const VOICE_MAX_SECONDS = 30;
const VOICE_MAX_BYTES = 2 * 1024 * 1024;

function createSessionId(): string {
  return `pos_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE));
  }
  return btoa(binary);
}

function formatVoiceTimer(sec: number): string {
  const clamped = Math.max(0, Math.min(VOICE_MAX_SECONDS, Math.trunc(sec)));
  return `00:${String(clamped).padStart(2, '0')} / 00:${VOICE_MAX_SECONDS}`;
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
  const [quotaBanner, setQuotaBanner] = useState<{ kind: 'warn' | 'exhausted'; text: string } | null>(
    null
  );
  const [quotaStatus, setQuotaStatus] = useState<{
    dailyLimit: number;
    dailyRem: number | null;
    monthlyLimit: number;
    monthlyRem: number | null;
  } | null>(null);
  const [selectedIdsByAction, setSelectedIdsByAction] = useState<Record<string, string[]>>({});
  const [durationByAction, setDurationByAction] = useState<
    Record<string, 'today' | 'indefinite' | 'multiple_days'>
  >({});
  const [highAckByAction, setHighAckByAction] = useState<Record<string, boolean>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const inputId = useId();
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastCompositionEndRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const voiceCancelledRef = useRef(false);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const voiceSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  function releaseVoiceResources(): void {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop failure
        }
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
  }

  useEffect(() => {
    if (!open) {
      voiceCancelledRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors on close
        }
      }
      releaseVoiceResources();
      setVoiceState('idle');
      setRecordingSeconds(0);
    }
    return () => {
      voiceCancelledRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      releaseVoiceResources();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !tenantId || !workerBase) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetcher(
          `${workerBase}/api/analytics/chat/quota?tenant_id=${encodeURIComponent(tenantId)}`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'X-Tenant-ID': tenantId,
            },
          }
        );
        if (!res.ok || cancelled) return;
        const payload = (await res.json().catch(() => null)) as AnalyticsChatQuotaResponseDto | null;
        if (!cancelled && payload?.ok) {
          applyQuotaSnapshot(payload);
        }
      } catch {
        // Ignore initial quota fetch failures so chat input remains usable.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tenantId, workerBase, fetcher]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  if (!open) return null;

  async function transcribeAudioBlob(blob: Blob, mimeType: string): Promise<void> {
    if (blob.size <= 0) {
      setVoiceState('idle');
      setErrorMsg(t('analyticsChatVoiceEmpty'));
      return;
    }
    if (blob.size > VOICE_MAX_BYTES) {
      setVoiceState('idle');
      setErrorMsg(t('analyticsChatVoiceError'));
      return;
    }

    setVoiceState('transcribing');
    try {
      const arrayBuf = await blob.arrayBuffer();
      const audioBase64 = arrayBufferToBase64(arrayBuf);
      const res = await fetcher(
        `${workerBase}/api/analytics/chat/transcribe?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Tenant-ID': tenantId,
          },
          body: JSON.stringify({
            audio_base64: audioBase64,
            mime_type: mimeType || blob.type || 'audio/webm',
          }),
        }
      );
      const payload = (await res.json().catch(() => ({}))) as AnalyticsChatTranscribeResponseDto;
      if (!res.ok || !payload.ok) {
        const mappedVoiceError = mapAnalyticsApiError(payload.error, 'voice');
        if (mappedVoiceError) {
          setErrorMsg(mappedVoiceError);
          return;
        }
        throw new Error(payload.message || payload.error || `HTTP ${res.status}`);
      }
      const transcript = (payload.text || '').trim();
      if (!transcript) {
        setErrorMsg(t('analyticsChatVoiceEmpty'));
      } else {
        setInput((prev) => {
          const base = prev.trim();
          const combined = base ? `${base} ${transcript}` : transcript;
          return combined.slice(0, 500);
        });
        setTimeout(() => {
          inputRef.current?.focus();
        }, 0);
      }
    } catch (err) {
      console.error('[analytics-chat] voice transcribe failed:', err);
      setErrorMsg(t('analyticsChatVoiceError'));
    } finally {
      setVoiceState('idle');
      setRecordingSeconds(0);
    }
  }

  function stopRecording(cancel: boolean): void {
    voiceCancelledRef.current = cancel;
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        releaseVoiceResources();
        setVoiceState('idle');
      }
    } else {
      releaseVoiceResources();
      setVoiceState('idle');
    }
  }

  async function startRecording(): Promise<void> {
    if (!voiceSupported || loading || voiceState !== 'idle') return;
    setErrorMsg(null);
    voiceCancelledRef.current = false;
    setRecordingSeconds(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = voiceCancelledRef.current;
        const resolvedMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: resolvedMime });
        releaseVoiceResources();
        if (wasCancelled) {
          setVoiceState('idle');
          setRecordingSeconds(0);
          return;
        }
        void transcribeAudioBlob(blob, resolvedMime);
      };

      recorder.start(250);
      setVoiceState('recording');

      let elapsed = 0;
      voiceTimerRef.current = setInterval(() => {
        elapsed += 1;
        setRecordingSeconds(elapsed);
        if (elapsed >= VOICE_MAX_SECONDS) {
          stopRecording(false);
        }
      }, 1000);
    } catch (err: any) {
      releaseVoiceResources();
      setVoiceState('idle');
      const errName = String(err?.name || '');
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setErrorMsg(t('analyticsChatVoiceDenied'));
      } else {
        setErrorMsg(t('analyticsChatVoiceError'));
      }
    }
  }

  function mapAnalyticsApiError(
    code: string | undefined,
    source: 'chat' | 'voice'
  ): string | null {
    switch (code) {
      case 'ANALYTICS_DAILY_TOKEN_QUOTA_EXCEEDED':
        return t('analyticsChatDailyTokenLimitError');
      case 'ANALYTICS_MONTHLY_TOKEN_QUOTA_EXCEEDED':
        return t('analyticsChatMonthlyTokenLimitError');
      case 'ANALYTICS_DAILY_QUOTA_EXCEEDED':
        return t('analyticsChatDailyQuotaError');
      case 'ANALYTICS_RATE_LIMITED':
      case 'ANALYTICS_VOICE_RATE_LIMITED':
        return t('analyticsChatRateLimitError');
      case 'ANALYTICS_VOICE_DAILY_QUOTA_EXCEEDED':
        return t('analyticsChatVoiceQuotaError');
      default:
        return source === 'voice' ? null : null;
    }
  }

  function applyQuotaSnapshot(payload: {
    daily_token_limit?: number;
    tokens_remaining_today?: number | null;
    monthly_token_limit?: number;
    tokens_remaining_month?: number | null;
  }): void {
    const dailyLimit = typeof payload.daily_token_limit === 'number' ? payload.daily_token_limit : 0;
    const dailyRem =
      typeof payload.tokens_remaining_today === 'number' ? payload.tokens_remaining_today : null;
    const monthlyLimit =
      typeof payload.monthly_token_limit === 'number' ? payload.monthly_token_limit : 0;
    const monthlyRem =
      typeof payload.tokens_remaining_month === 'number' ? payload.tokens_remaining_month : null;

    if (dailyLimit > 0 || monthlyLimit > 0) {
      setQuotaStatus({ dailyLimit, dailyRem, monthlyLimit, monthlyRem });
    }

    if (dailyLimit > 0 && dailyRem !== null) {
      if (dailyRem <= 0) {
        setQuotaBanner({ kind: 'exhausted', text: t('analyticsChatDailyTokenLimitError') });
        return;
      }
      if (dailyRem <= dailyLimit * 0.2) {
        setQuotaBanner({
          kind: 'warn',
          text: t('analyticsChatTokenLowWarning').replace('{count}', dailyRem.toLocaleString()),
        });
        return;
      }
    }

    if (monthlyLimit > 0 && monthlyRem !== null) {
      if (monthlyRem <= 0) {
        setQuotaBanner({ kind: 'exhausted', text: t('analyticsChatMonthlyTokenLimitError') });
        return;
      }
      if (monthlyRem <= monthlyLimit * 0.2) {
        setQuotaBanner({
          kind: 'warn',
          text: t('analyticsChatMonthlyTokenLowWarning').replace(
            '{count}',
            monthlyRem.toLocaleString()
          ),
        });
        return;
      }
    }

    setQuotaBanner(null);
  }

  function resolveHeaderQuotaPill(): {
    tone: 'ok' | 'warn' | 'exhausted';
    label: string;
    title: string;
  } | null {
    if (!quotaStatus) return null;
    const candidates: Array<{ scope: 'today' | 'month'; pct: number; rem: number; limit: number }> = [];
    if (quotaStatus.dailyLimit > 0 && quotaStatus.dailyRem !== null) {
      const pct = Math.max(0, Math.min(100, Math.round((quotaStatus.dailyRem / quotaStatus.dailyLimit) * 100)));
      candidates.push({ scope: 'today', pct, rem: quotaStatus.dailyRem, limit: quotaStatus.dailyLimit });
    }
    if (quotaStatus.monthlyLimit > 0 && quotaStatus.monthlyRem !== null) {
      const pct = Math.max(0, Math.min(100, Math.round((quotaStatus.monthlyRem / quotaStatus.monthlyLimit) * 100)));
      candidates.push({ scope: 'month', pct, rem: quotaStatus.monthlyRem, limit: quotaStatus.monthlyLimit });
    }
    if (candidates.length === 0) return null;

    candidates.sort((a, b) => a.pct - b.pct);
    const primary = candidates[0];
    if (!primary) return null;
    const tone: 'ok' | 'warn' | 'exhausted' =
      primary.pct <= 0 ? 'exhausted' : primary.pct <= 20 ? 'warn' : 'ok';
    const template =
      primary.scope === 'today' ? t('analyticsChatQuotaPillToday') : t('analyticsChatQuotaPillMonth');
    const titleParts = candidates.map(
      (c) => `${c.scope === 'today' ? 'Today' : 'Month'}: ${c.rem.toLocaleString()} / ${c.limit.toLocaleString()} tokens`
    );
    return {
      tone,
      label: template.replace('{pct}', String(primary.pct)),
      title: titleParts.join(' · '),
    };
  }

  const headerQuotaPill = resolveHeaderQuotaPill();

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
        const mappedChatError = mapAnalyticsApiError(payload.error, 'chat');
        if (mappedChatError) {
          if (payload.error === 'ANALYTICS_DAILY_TOKEN_QUOTA_EXCEEDED') {
            setQuotaStatus((prev) => ({
              dailyLimit: prev?.dailyLimit ?? 1,
              dailyRem: 0,
              monthlyLimit: prev?.monthlyLimit ?? 0,
              monthlyRem: prev?.monthlyRem ?? null,
            }));
            setQuotaBanner({ kind: 'exhausted', text: mappedChatError });
          } else if (payload.error === 'ANALYTICS_MONTHLY_TOKEN_QUOTA_EXCEEDED') {
            setQuotaStatus((prev) => ({
              dailyLimit: prev?.dailyLimit ?? 0,
              dailyRem: prev?.dailyRem ?? null,
              monthlyLimit: prev?.monthlyLimit ?? 1,
              monthlyRem: 0,
            }));
            setQuotaBanner({ kind: 'exhausted', text: mappedChatError });
          }
          setErrorMsg(mappedChatError);
          return;
        }
        throw new Error(payload.message || payload.error || `HTTP ${res.status}`);
      }

      applyQuotaSnapshot(payload);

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

  const hasInput = input.trim().length > 0;
  const showSendButton = hasInput || !voiceSupported;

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
              {headerQuotaPill && (
                <div
                  className={`analytics-chat-quota-pill is-${headerQuotaPill.tone}`}
                  title={headerQuotaPill.title}
                  data-testid="analytics-chat-quota-pill"
                >
                  <span className="analytics-chat-quota-dot" aria-hidden="true" />
                  <span>{headerQuotaPill.label}</span>
                </div>
              )}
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

        {quotaBanner && (
          <div
            className={`analytics-chat-quota-banner is-${quotaBanner.kind}`}
            role="status"
            data-testid="analytics-chat-quota-banner"
          >
            <AlertTriangleIcon size={14} />
            <span>{quotaBanner.text}</span>
          </div>
        )}

        {voiceState === 'recording' ? (
          <div className="analytics-chat-footer">
            <div
              className="analytics-chat-composer-pill analytics-chat-voice-bar is-recording"
              data-testid="analytics-voice-recording-bar"
            >
              <button
                type="button"
                className="analytics-chat-voice-cancel-btn"
                onClick={() => stopRecording(true)}
                aria-label={t('analyticsChatVoiceCancel')}
                title={t('analyticsChatVoiceCancel')}
              >
                <CloseIcon size={18} />
              </button>
              <div className="analytics-chat-voice-status" aria-live="polite">
                <span className="analytics-chat-voice-wave" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </span>
                <span className="analytics-chat-voice-label">
                  {t('analyticsChatVoiceRecording')} · {formatVoiceTimer(recordingSeconds)}
                </span>
              </div>
              <button
                type="button"
                className="analytics-chat-voice-stop-btn"
                onClick={() => stopRecording(false)}
                aria-label={t('analyticsChatVoiceStop')}
                title={t('analyticsChatVoiceStop')}
              >
                <SquareIcon size={13} />
                <span>{t('analyticsChatVoiceStop')}</span>
              </button>
            </div>
          </div>
        ) : voiceState === 'transcribing' ? (
          <div className="analytics-chat-footer">
            <div
              className="analytics-chat-composer-pill analytics-chat-voice-bar is-transcribing"
              data-testid="analytics-voice-transcribing-bar"
            >
              <div className="analytics-chat-voice-status transcribing" role="status">
                <span className="analytics-chat-spinner" aria-hidden="true" />
                <span>{t('analyticsChatVoiceTranscribing')}</span>
              </div>
            </div>
          </div>
        ) : (
          <form
            className="analytics-chat-footer"
            onSubmit={(ev) => {
              ev.preventDefault();
              void sendQuestion(input);
            }}
          >
            <label htmlFor={inputId} className="analytics-chat-sr-only">
              {t('analyticsChatPlaceholder')}
            </label>
            <div className="analytics-chat-composer-pill">
              <div className="analytics-chat-input-wrap" data-replicated-value={input}>
                <textarea
                  id={inputId}
                  ref={inputRef}
                  rows={1}
                  className="analytics-chat-input"
                  value={input}
                  onChange={(ev) => setInput(ev.target.value)}
                  onCompositionEnd={(ev) => {
                    lastCompositionEndRef.current = ev.timeStamp;
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' && !ev.shiftKey) {
                      if (
                        ev.nativeEvent.isComposing ||
                        ev.keyCode === 229 ||
                        (lastCompositionEndRef.current !== null &&
                          Math.abs(ev.timeStamp - lastCompositionEndRef.current) < 50)
                      ) {
                        return;
                      }
                      ev.preventDefault();
                      if (!hasInput || loading) return;
                      const form = ev.currentTarget.form;
                      if (form && typeof form.requestSubmit === 'function') {
                        form.requestSubmit();
                      } else {
                        void sendQuestion(input);
                      }
                    }
                  }}
                  placeholder={t('analyticsChatPlaceholder')}
                  maxLength={500}
                  disabled={loading}
                />
              </div>
              <div className="analytics-chat-composer-actions">
                {voiceSupported && (
                  <button
                    type="button"
                    className="analytics-chat-mic-btn"
                    onClick={() => void startRecording()}
                    disabled={loading}
                    aria-label={t('analyticsChatVoiceStart')}
                    title={t('analyticsChatVoiceStart')}
                    data-testid="analytics-chat-mic-btn"
                  >
                    <MicIcon size={19} />
                  </button>
                )}
                <button
                  type="submit"
                  className="analytics-chat-send-btn"
                  hidden={!showSendButton}
                  tabIndex={showSendButton ? 0 : -1}
                  disabled={loading || !hasInput}
                  aria-label={t('analyticsChatSend')}
                  title={t('analyticsChatSend')}
                  data-testid="analytics-chat-send-btn"
                >
                  <ArrowUpIcon size={19} />
                </button>
              </div>
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}
