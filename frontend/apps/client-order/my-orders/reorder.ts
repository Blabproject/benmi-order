import { request } from './api';
import { action, money, node, tx } from './dom';
import {
  getMyOrdersWindow,
  type LoadDetailOptions,
  type ReorderQuoteResponse,
} from './types';

export interface ReorderControllerDeps {
  content: HTMLElement;
  clearFooter: () => void;
  exitPlacedMode: () => void;
  syncBackControl: () => void;
  message: (label: string, button?: string, handler?: () => void) => void;
  showError: (error: Error, retry: () => void) => void;
  loadDetail: (id: string, options?: LoadDetailOptions) => void;
  close: () => void;
  nextView: () => number;
  isCurrentView: (generation: number) => boolean;
  setSelected: (id: string) => void;
  setNavigating: (value: boolean) => void;
  getFromList: () => boolean;
}

export interface ReorderController {
  preview: (id: string, expected?: ReorderQuoteResponse | null, fingerprint?: string) => Promise<void>;
}

function reorderBlocked(): boolean {
  const w = getMyOrdersWindow();
  return Boolean(w.isAppendMode || w.isEditOrderMode || w.isSubmitting || w.LinePayCheckout?.blocked?.());
}

function draft(): { items: unknown[]; orderSelections: unknown[]; time: string | undefined } {
  const w = getMyOrdersWindow();
  const chosen = (document.getElementById('pickup-date') as HTMLInputElement | null)?.value;
  const time = (document.getElementById('pickup-time') as HTMLInputElement | HTMLSelectElement | null)?.value;
  return {
    items: w.DetailCheckout ? w.DetailCheckout.items() : [],
    orderSelections: w.DetailCheckout ? w.DetailCheckout.selections() : [],
    time: chosen && time ? chosen + ' ' + time : undefined,
  };
}

function quoteSignature(quote: ReorderQuoteResponse): string {
  return JSON.stringify([
    quote.total,
    quote.catalogRevision,
    quote.items.map(({ lineId: _lineId, ...line }) => line),
  ]);
}

function stageCart(quote: ReorderQuoteResponse): Array<[Record<string, unknown>, Record<string, unknown>]> {
  const w = getMyOrdersWindow();
  const menu = w.bootstrapData;
  if (!menu?.unifiedMenu || Number(menu.menuCatalogRevision) !== quote.catalogRevision) {
    throw new Error('REORDER_CHANGED');
  }
  const products = new Map(
    (menu.catalog || []).flatMap((category) => category.items.map((item) => [item.id, { category, item }]))
  );
  const nextCart: Record<string, number> = Object.create(null);
  const notes: Record<string, Array<{ note: string }>> = Object.create(null);
  const bundles: Record<string, Array<{ portionIndex: number; groups: unknown[] }>> = Object.create(null);
  for (const line of quote.items) {
    const product = products.get(line.itemId);
    if (!product || product.item.isOutOfStock || Number(product.item.price) !== Number(line.unitPrice)) {
      throw new Error('REORDER_CHANGED');
    }
    const key = product.category.slug + '_' + product.item.name;
    const quantity = nextCart[key] || 0;
    nextCart[key] = quantity + line.quantity;
    notes[key] ||= [];
    const hasGroups = Boolean(product.item.bundleRule?.groups?.length);
    const keyNotes = (notes[key] ||= []);
    const keyBundles = hasGroups ? (bundles[key] ||= []) : null;
    for (const portion of line.portions) {
      if (keyBundles) keyBundles.push({ portionIndex: keyBundles.length, groups: portion.groups });
      else if (portion.groups.length) throw new Error('REORDER_CHANGED');
      const lineNote = (line as { note?: string }).note;
      keyNotes.push({ note: [lineNote, portion.note].filter(Boolean).join('\n') });
    }
  }
  return [
    [(w.cart || {}) as Record<string, unknown>, nextCart as Record<string, unknown>],
    [(w.customizeData || {}) as Record<string, unknown>, notes as Record<string, unknown>],
    [(w.bundleCartData || {}) as Record<string, unknown>, bundles as Record<string, unknown>],
  ];
}

export function createReorderController(deps: ReorderControllerDeps): ReorderController {
  function showQuote(quote: ReorderQuoteResponse, confirm: () => void, id: string): void {
    const view = getMyOrdersWindow().OrderDetailView;
    const card = node('section', 'my-orders-card');
    card.append(node('h2', '', tx('reorder_title')));
    const items = node('ul', 'my-orders-quote');
    quote.items.slice(quote.existingLines).forEach((line, index) => {
      const item = node('li');
      item.append(node('strong', '', line.quantity + ' × ' + line.name + ' · ' + money(line.subtotal)));
      const previous = quote.previousSubtotals[index];
      if (previous !== line.subtotal) {
        item.append(node('p', 'my-orders-muted', tx('reorder_price', { old: money(previous), new: money(line.subtotal) })));
      }
      for (const portion of line.portions) {
        const choices = view ? view.choices(portion.groups).map((choice) => choice.value) : [];
        if (portion.note) choices.push(portion.note);
        if (choices.length) item.append(node('p', 'my-orders-muted', choices.join(' · ')));
      }
      items.append(item);
    });
    const total = node('p', 'my-orders-row');
    total.append(node('span', '', tx('reorder_total')), node('strong', '', money(quote.total)));
    const actions = node('div', 'my-orders-actions');
    actions.append(
      action('reorder_cancel', () => deps.loadDetail(id, { fromList: deps.getFromList() })),
      action('reorder_add', confirm, true)
    );
    card.append(items, total, actions);
    deps.clearFooter();
    deps.content.replaceChildren(card);
  }

  async function preview(
    id: string,
    expected: ReorderQuoteResponse | null = null,
    fingerprint = ''
  ): Promise<void> {
    deps.exitPlacedMode();
    deps.clearFooter();
    const generation = deps.nextView();
    deps.setSelected(id);
    deps.setNavigating(true);
    deps.syncBackControl();
    deps.message('reorder_loading');
    const w = getMyOrdersWindow();
    try {
      if (reorderBlocked()) throw new Error('REORDER_LOCKED');
      if (!w.bootstrapData?.unifiedMenu || !w.DetailCheckout?.enabled()) throw new Error('REORDER_MANUAL');
      const input = draft();
      const signature = JSON.stringify(input);
      const quote = await request<ReorderQuoteResponse>('/reorder', { id }, input);
      if (!deps.isCurrentView(generation)) return;
      if (expected && signature === fingerprint && quoteSignature(quote) === quoteSignature(expected)) {
        if (Number(w.bootstrapData?.menuCatalogRevision) !== quote.catalogRevision && w.fetchMenu) {
          await w.fetchMenu();
        }
        if (!deps.isCurrentView(generation)) return;
        if (reorderBlocked() || JSON.stringify(draft()) !== signature) throw new Error('REORDER_CHANGED');
        const stages = stageCart(quote);
        const replace = (target: Record<string, unknown>, values: Record<string, unknown>) => {
          for (const key of Object.keys(target)) delete target[key];
          Object.assign(target, values);
        };
        const originals = stages.map(([target]) => [target, { ...target }] as const);
        try {
          stages.forEach(([target, values]) => replace(target, values));
          w.renderDynamicCatalog?.();
          w.updateTotal?.();
          w.updateFooterButtonState?.();
        } catch {
          originals.forEach(([target, values]) => replace(target, values));
          w.renderDynamicCatalog?.();
          w.updateTotal?.();
          throw new Error('REORDER_CHANGED');
        }
        deps.close();
        w.scrollToSec?.('sec-checkout');
        return;
      }
      showQuote(quote, () => { void preview(id, quote, signature); }, id);
      if (expected) deps.content.prepend(node('p', 'my-orders-page-note', tx('reorder_changed')));
    } catch (error) {
      if (!deps.isCurrentView(generation)) return;
      const err = error as Error;
      const errCode = err.message;
      if (
        errCode === 'LINE_LOGIN_REQUIRED' ||
        errCode === 'ORDERS_UNAVAILABLE' ||
        errCode === 'LINE_IDENTITY_UNAVAILABLE' ||
        err.name === 'TimeoutError'
      ) {
        deps.showError(err, () => { void preview(id); });
      } else if (errCode === 'REORDER_MANUAL' || errCode === 'REORDER_LOCKED' || errCode === 'REORDER_CHANGED') {
        deps.message(
          errCode.toLowerCase(),
          errCode === 'REORDER_CHANGED' ? 'retry' : 'menu',
          errCode === 'REORDER_CHANGED' ? () => { void preview(id); } : deps.close
        );
      } else {
        deps.message('reorder_unavailable', 'menu', deps.close);
      }
    } finally {
      if (deps.isCurrentView(generation)) deps.setNavigating(false);
    }
  }

  return { preview };
}
