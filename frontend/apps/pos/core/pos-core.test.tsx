import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18N, setLanguage, t } from './i18n';
import {
  countItemsFromContent,
  escapeHtml,
  formatOrderTotal,
  parsePickupTimeMs,
  parsePortionCustomizations,
  shortItems
} from './order-formatters';
import { getTenantIdFromUrl, mergePosRequestHeaders } from './env-and-auth';
import { BlabContactModal } from '../modals/BlabContactModal';
import { StartShiftModal } from '../modals/StartShiftModal';
import { StoreActivationModal } from '../modals/StoreActivationModal';
import { usePosSessionStore } from '../stores/pos-session-store';

describe('POS Core I18N & formatters', () => {
  beforeEach(() => {
    setLanguage('zh-TW');
  });

  it('provides dual-locale dictionaries from single-source pos-dictionary', () => {
    expect(Object.keys(I18N['zh-TW']).length).toBeGreaterThan(1000);
    expect(Object.keys(I18N.vi).length).toBe(Object.keys(I18N['zh-TW']).length);
    expect(t('panelLeftTitle')).toBe(I18N['zh-TW'].panelLeftTitle);
    setLanguage('vi');
    expect(t('panelLeftTitle')).toBe(I18N.vi.panelLeftTitle);
    expect(usePosSessionStore.getState().locale).toBe('vi');
  });

  it('formats order totals, item counts, HTML escaping, and portions accurately', () => {
    expect(escapeHtml('<script>"a&b"</script>')).toBe('&lt;script&gt;&quot;a&amp;b&quot;&lt;/script&gt;');
    expect(formatOrderTotal({ total: 1250 })).toBe('$1,250');
    expect(formatOrderTotal({ content: '💰 總金額：$380' })).toBe('$380');
    expect(countItemsFromContent('2份 x 招牌法國麵包\n1份 x 越式咖啡')).toBe(3);
    expect(shortItems({ items: [{ item_name: '法包', quantity: 2, selected_options: ['小辣'] }] })).toBe(
      '2份 x 法包 (小辣)'
    );
    expect(parsePickupTimeMs('2026-12-15 14:30')).toBeGreaterThan(0);
    const parsed = parsePortionCustomizations('第一份: 小辣、不要香菜、第二份: 不辣');
    expect(parsed?.portions).toHaveLength(2);
    expect(parsed?.portions[0]?.chips).toEqual(['小辣', '不要香菜']);
  });

  it('merges POS auth headers without clobbering existing headers', () => {
    const merged = mergePosRequestHeaders({ 'X-Custom': '1' }, true, 'tok_abc');
    expect(merged['X-Custom']).toBe('1');
    expect(merged['Content-Type']).toBe('application/json');
    expect(merged.Authorization).toBe('Bearer tok_abc');
    expect(typeof getTenantIdFromUrl()).toBe('string');
  });
});

describe('POS Global React Modals', () => {
  beforeEach(() => {
    setLanguage('zh-TW');
  });

  it('renders BlabContactModal, StartShiftModal, and StoreActivationModal with required IDs and live locale', () => {
    const { rerender } = render(
      <>
        <BlabContactModal />
        <StartShiftModal />
        <StoreActivationModal />
      </>
    );

    expect(document.getElementById('blabContactModal')).not.toBeNull();
    expect(document.getElementById('startShiftModal')).not.toBeNull();
    expect(document.getElementById('storeActivationModal')).not.toBeNull();
    expect(document.getElementById('storeActivationForm')).not.toBeNull();
    expect(screen.getByText(I18N['zh-TW'].startShiftTitle!)).toBeTruthy();

    setLanguage('vi');
    rerender(
      <>
        <BlabContactModal />
        <StartShiftModal />
        <StoreActivationModal />
      </>
    );
    expect(screen.getByText(I18N.vi.startShiftTitle!)).toBeTruthy();
  });
});
