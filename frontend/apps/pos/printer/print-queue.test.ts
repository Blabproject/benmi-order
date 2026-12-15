import { describe, expect, it, vi } from 'vitest';
import { PrintTaskQueue } from './print-queue';

describe('PrintTaskQueue', () => {
  it('serializes print tasks and releases activeJobsCount exactly once on rejection', async () => {
    const events: Array<{ isPrinting: boolean; activeJobsCount: number }> = [];
    const mockWindow = {
      dispatchEvent: vi.fn((event: CustomEvent) => {
        events.push(event.detail);
      }),
      updatePrintActionAvailability: vi.fn(),
    };

    const queue = new PrintTaskQueue({
      getDocument: () => undefined,
      getWindow: () => mockWindow,
    });

    let rejectFirst!: (err: Error) => void;
    let resolveSecond!: (val: string) => void;
    const order: string[] = [];

    const first = queue.enqueuePrintTask(
      () =>
        new Promise<string>((_res, rej) => {
          order.push('start-1');
          rejectFirst = rej;
        })
    );
    const second = queue.enqueuePrintTask(
      () =>
        new Promise<string>((res) => {
          order.push('start-2');
          resolveSecond = res;
        })
    );

    await Promise.resolve();
    expect(order).toEqual(['start-1']);
    expect(queue.activeJobsCount).toBe(2);
    expect(queue.isPrinterBusy()).toBe(true);

    rejectFirst(new Error('bluetooth offline'));
    await expect(first).rejects.toThrow('bluetooth offline');
    await Promise.resolve();

    expect(order).toEqual(['start-1', 'start-2']);
    expect(queue.activeJobsCount).toBe(1);
    expect(queue.isPrinterBusy()).toBe(true);

    resolveSecond('ok');
    await expect(second).resolves.toBe('ok');

    expect(queue.activeJobsCount).toBe(0);
    expect(queue.isPrinterBusy()).toBe(false);
    expect(events).toEqual([
      { isPrinting: true, activeJobsCount: 1 },
      { isPrinting: false, activeJobsCount: 0 },
    ]);
  });

  it('serializes whole-order batches without interleaving and tracks queued order keys', async () => {
    const queue = new PrintTaskQueue({
      getDocument: () => undefined,
      getWindow: () => undefined,
    });

    const timeline: string[] = [];
    let releaseFirst!: () => void;

    let sawQueuedInsideCallback = false;
    const batch1 = queue.enqueueOrderBatch(
      'order-1',
      async () => {
        timeline.push('order-1:bill');
        await new Promise<void>((res) => {
          releaseFirst = res;
        });
        timeline.push('order-1:stickers');
        return 'done-1';
      },
      undefined,
      () => {
        sawQueuedInsideCallback = queue._queuedOrderKeys.has('order-1') && queue.isPrinterBusy();
      }
    );
    expect(sawQueuedInsideCallback).toBe(true);

    const batch2 = queue.enqueueOrderBatch('order-2', async () => {
      timeline.push('order-2:bill');
      timeline.push('order-2:stickers');
      return 'done-2';
    });

    await Promise.resolve();
    expect(queue._queuedOrderKeys.has('order-1')).toBe(true);
    expect(queue._queuedOrderKeys.has('order-2')).toBe(true);
    expect(timeline).toEqual(['order-1:bill']);

    releaseFirst();
    const [r1, r2] = await Promise.all([batch1, batch2]);
    expect(r1).toBe('done-1');
    expect(r2).toBe('done-2');
    expect(timeline).toEqual([
      'order-1:bill',
      'order-1:stickers',
      'order-2:bill',
      'order-2:stickers',
    ]);
    expect(queue._queuedOrderKeys.size).toBe(0);
    expect(queue.isPrinterBusy()).toBe(false);
  });

  it('toggles DOM print controls disabled state and restores prior disabled attribute', () => {
    const btnEnabled = document.createElement('button');
    btnEnabled.setAttribute('data-print-action', 'full');
    btnEnabled.disabled = false;

    const btnAlreadyDisabled = document.createElement('button');
    btnAlreadyDisabled.setAttribute('data-print-action', 'bill');
    btnAlreadyDisabled.disabled = true;

    document.body.append(btnEnabled, btnAlreadyDisabled);

    const updateAvailability = vi.fn();
    const queue = new PrintTaskQueue({
      getDocument: () => document,
      getWindow: () => ({
        dispatchEvent: vi.fn(),
        updatePrintActionAvailability: updateAvailability,
      }),
    });

    queue.setPrintingState(true);
    expect(btnEnabled.disabled).toBe(true);
    expect(btnAlreadyDisabled.disabled).toBe(true);
    expect(btnEnabled.classList.contains('is-printing')).toBe(true);

    queue.setPrintingState(false);
    expect(btnEnabled.disabled).toBe(false);
    expect(btnAlreadyDisabled.disabled).toBe(true);
    expect(btnEnabled.classList.contains('is-printing')).toBe(false);
    expect(updateAvailability).toHaveBeenCalledTimes(1);

    btnEnabled.remove();
    btnAlreadyDisabled.remove();
  });
});
