import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface CircuitBreakerProps {
  tenantId: string;
  workerBase: string;
  stage: string;
  onTrip?: (error: Error, stage: string) => void;
  fetchImpl?: typeof fetch;
  children: ReactNode;
}

interface CircuitBreakerState {
  tripped: boolean;
}

export const CIRCUIT_BREAKER_SESSION_KEY = 'client_order_v2_tripped';

export function markCircuitBreakerTripped(tenantId: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(`${CIRCUIT_BREAKER_SESSION_KEY}:${tenantId}`, '1');
    }
  } catch {
    // Ignore storage failures
  }
}

export function isCircuitBreakerTripped(tenantId: string): boolean {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(`${CIRCUIT_BREAKER_SESSION_KEY}:${tenantId}`) === '1';
    }
  } catch {
    // Ignore storage failures
  }
  return false;
}

export function reportCircuitBreakerTelemetry(params: {
  tenantId: string;
  workerBase: string;
  stage: string;
  errorCode: string;
  errorMessage: string;
  fetchImpl?: typeof fetch;
}): void {
  const fetchFn = params.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!fetchFn) return;

  const base = params.workerBase.replace(/\/$/, '');
  const url = `${base}/api/telemetry/checkout-event?tenant_id=${encodeURIComponent(params.tenantId)}`;
  try {
    void Promise.resolve(
      fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          eventType: 'circuit_breaker_tripped',
          checkoutVersion: 'v2',
          stage: params.stage,
          errorCode: params.errorCode,
          errorMessage: params.errorMessage,
        }),
      })
    ).catch(() => {
      // Never throw from telemetry
    });
  } catch {
    // Ignore synchronous fetch error
  }
}

/**
 * React ErrorBoundary protecting Money Path V2 UI roots.
 * If any runtime or rendering exception occurs, it records telemetry, marks
 * the session as fallen back to legacy, invokes `onTrip`, and renders `null`
 * so the legacy flow takes over cleanly without blocking customer orders.
 */
export class CircuitBreaker extends Component<CircuitBreakerProps, CircuitBreakerState> {
  override state: CircuitBreakerState = { tripped: false };

  static getDerivedStateFromError(): CircuitBreakerState {
    return { tripped: true };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    markCircuitBreakerTripped(this.props.tenantId);
    reportCircuitBreakerTelemetry({
      tenantId: this.props.tenantId,
      workerBase: this.props.workerBase,
      stage: this.props.stage,
      errorCode: 'UI_RENDER_CRASH',
      errorMessage: error.message || 'Unknown render error',
      fetchImpl: this.props.fetchImpl,
    });
    this.props.onTrip?.(error, this.props.stage);
  }

  override render(): ReactNode {
    if (this.state.tripped) {
      return null;
    }
    return this.props.children;
  }
}
