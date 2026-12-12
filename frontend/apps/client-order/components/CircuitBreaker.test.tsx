import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CircuitBreaker, isCircuitBreakerTripped } from './CircuitBreaker';

function Bomb(): never {
  throw new Error('Unexpected V2 render crash');
}

describe('CircuitBreaker', () => {
  afterEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('catches render errors, sends telemetry, sets session fallback flag, and renders null', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    const onTrip = vi.fn();

    render(
      <div data-testid="host">
        <CircuitBreaker tenantId="t_cb" workerBase="https://worker.test" stage="modal" onTrip={onTrip} fetchImpl={fetchImpl as unknown as typeof fetch}>
          <Bomb />
        </CircuitBreaker>
      </div>
    );

    expect(screen.getByTestId('host').textContent).toBe('');
    expect(onTrip).toHaveBeenCalledTimes(1);
    expect(isCircuitBreakerTripped('t_cb')).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
