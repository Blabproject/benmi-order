export interface PrintQueueDomHost {
  getDocument: () => Document | undefined;
  getWindow: () => Window | Record<string, unknown> | undefined;
}

export class PrintTaskQueue {
  private _printQueue: Promise<unknown> = Promise.resolve();
  private _orderPrintQueue: Promise<unknown> = Promise.resolve();
  public _inFlightOrderKeys: Set<string> = new Set();
  public _inFlightStaffRounds: Set<string> = new Set();
  public _queuedOrderKeys: Set<string> = new Set();
  public _pendingBatches = 0;
  public isPrinting = false;
  public activeJobsCount = 0;

  private readonly host: PrintQueueDomHost;

  constructor(host: PrintQueueDomHost) {
    this.host = host;
  }

  enqueuePrintTask<T>(taskFn: () => Promise<T> | T): Promise<T> {
    this.activeJobsCount = (this.activeJobsCount || 0) + 1;
    this.setPrintingState(true);

    // Release the counter exactly once, including when taskFn rejects.
    const queuedPromise = this._printQueue.then(taskFn).finally(() => {
      this.activeJobsCount = Math.max(0, (this.activeJobsCount || 1) - 1);
      if (this.activeJobsCount === 0 && !this._pendingBatches) {
        this.setPrintingState(false);
      }
    });

    this._printQueue = queuedPromise.catch(() => {});
    return queuedPromise;
  }

  enqueueOrderBatch<T>(
    orderKey: string,
    batchFn: () => Promise<T>,
    onFinally?: () => void,
    onEnqueued?: () => void
  ): Promise<T> {
    this._queuedOrderKeys.add(orderKey);
    this._pendingBatches++;
    this.setPrintingState(true);
    if (onEnqueued) onEnqueued();

    const job = this._orderPrintQueue
      .then(batchFn)
      .finally(() => {
        this._queuedOrderKeys.delete(orderKey);
        this._pendingBatches--;
        if (!this._pendingBatches && !this.activeJobsCount) {
          this.setPrintingState(false);
        }
        if (onFinally) onFinally();
      });

    this._orderPrintQueue = job.catch(() => {});
    return job;
  }

  setPrintingState(busy: boolean): void {
    const wasBusy = this.isPrinting;
    this.isPrinting = busy;
    const win = this.host.getWindow() as (Record<string, unknown> & Partial<Window>) | undefined;
    const doc = this.host.getDocument();

    if (win) {
      if (doc && typeof doc.querySelectorAll === 'function') {
        const printControls = doc.querySelectorAll<HTMLButtonElement>(
          '[data-print-action], #btn-review-quick-print'
        );
        printControls.forEach((el) => {
          el.classList.toggle('is-printing', busy);
          if (busy) {
            if (!el.hasAttribute('data-prev-disabled')) {
              el.setAttribute('data-prev-disabled', el.disabled ? 'true' : 'false');
            }
            el.disabled = true;
          } else {
            const wasDisabled = el.getAttribute('data-prev-disabled') === 'true';
            el.disabled = wasDisabled;
            el.removeAttribute('data-prev-disabled');
          }
        });
        if (!busy && typeof win.updatePrintActionAvailability === 'function') {
          (win.updatePrintActionAvailability as () => void)();
        }
      }
      if (
        wasBusy !== busy &&
        typeof win.dispatchEvent === 'function' &&
        typeof CustomEvent !== 'undefined'
      ) {
        win.dispatchEvent(
          new CustomEvent('pos-printer-state-change', {
            detail: { isPrinting: busy, activeJobsCount: this.activeJobsCount },
          })
        );
      }
    }
  }

  isPrinterBusy(): boolean {
    return Boolean(this.isPrinting || this._pendingBatches || this.activeJobsCount > 0);
  }
}
