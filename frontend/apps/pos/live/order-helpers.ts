import {
  escapeHtmlSafe,
  getPrinter,
  resolveSymbol,
  tr,
  type BundleTextGroup,
  type ExtractedBundleInfo,
  type ExtractedCustomization,
  type LegacyOrderReviewData,
  type LiveOrderLike,
  type StructuredBundlePortion,
} from './types';

export function isOrderDineIn(order: LiveOrderLike | null | undefined): boolean {
  if (!order) return false;
  const opt = String(order.diningOption || order.dining_option || '')
    .toLowerCase()
    .trim();
  if (opt === 'dine_in' || opt === 'dinein' || opt === 'in') return true;
  if (opt === 'delivery' || opt === 'takeaway' || opt === 'take_out' || opt === 'out') return false;

  const table = getOrderTableNumber(order).trim();
  if (table) return true;

  const key = String(order.key || '').trim();
  if (/(?:^|-)D\d+/i.test(key)) return true;
  if (/(?:^|-)T\d+/i.test(key)) return false;

  const content = String(order.content || '');
  if (content.includes('內用') || content.includes('Tại chỗ') || content.includes('Ăn tại chỗ')) {
    return true;
  }
  if (content.includes('外帶') || content.includes('Mang đi') || content.includes('Mang về')) {
    return false;
  }

  const time = String(order.time || '');
  if (time.includes('現場內用') || time.includes('內用') || time.includes('Tại chỗ')) return true;
  if (time.includes('外帶') || time.includes('Mang đi')) return false;

  return false;
}

export function getOrderTableNumber(order: LiveOrderLike | null | undefined): string {
  if (!order) return '';
  if (order.tableNumber) return String(order.tableNumber).trim();
  if (order.table_number) return String(order.table_number).trim();
  const timeMatch = String(order.time || '').match(/桌號[：:\s]*([a-zA-Z0-9_-]+)/);
  if (timeMatch && timeMatch[1]) return timeMatch[1];
  const contentMatch = String(order.content || '').match(/(?:用餐桌號|桌號)[：:\s]*([a-zA-Z0-9_-]+)/);
  if (contentMatch && contentMatch[1]) return contentMatch[1];
  const noteMatch = String(order.note || '').match(/(?:用餐桌號|桌號)[：:\s]*([a-zA-Z0-9_-]+)/);
  if (noteMatch && noteMatch[1]) return noteMatch[1];
  return '';
}

// Live tiles show the clock time only; dates are not useful in the active queue.
export function formatLiveOrderTimeDisplay(order: LiveOrderLike | null | undefined): string {
  if (!order) return '-';

  const isOrderElapsedModeFn = resolveSymbol<(o: LiveOrderLike) => boolean>('isOrderElapsedMode');
  const formatOrderSubmissionTimeFn = resolveSymbol<(o: LiveOrderLike) => string>(
    'formatOrderSubmissionTime'
  );
  const formatPickupTimeDisplayFn = resolveSymbol<
    (time?: string, createdAt?: number | string, content?: string) => string
  >('formatPickupTimeDisplay');

  const isElapsed =
    typeof isOrderElapsedModeFn === 'function' ? isOrderElapsedModeFn(order) : isOrderDineIn(order);
  const rawDisplay = isElapsed
    ? typeof formatOrderSubmissionTimeFn === 'function'
      ? formatOrderSubmissionTimeFn(order)
      : formatPickupTimeDisplayFn?.(order.time) || ''
    : formatPickupTimeDisplayFn?.(order.time, order.createdAt, order.content) || '';
  const timeMatch = String(rawDisplay || '').match(/(\d{1,2}):(\d{2})/);

  if (!timeMatch || !timeMatch[1] || !timeMatch[2]) return rawDisplay || '-';
  return `${String(parseInt(timeMatch[1], 10)).padStart(2, '0')}:${timeMatch[2]}`;
}

export function isOrderMetadataText(text: unknown): boolean {
  if (!text) return true;
  const s = String(text).trim();
  if (s.startsWith('----') || s.startsWith('====') || s.includes('【') || s.includes('訂單')) {
    return true;
  }
  if (
    s.includes('用餐方式') ||
    s.includes('桌號') ||
    s.includes('聯絡電話') ||
    s.includes('備註') ||
    s.includes('付款方式') ||
    s.includes('總金額') ||
    s.includes('總計') ||
    s.includes('時間') ||
    s.includes('取餐')
  ) {
    return true;
  }
  if (
    s.includes('Hình thức') ||
    s.includes('Bàn số') ||
    s.includes('Số bàn') ||
    s.includes('SĐT') ||
    s.includes('Ghi chú') ||
    s.includes('Thanh toán') ||
    s.includes('Tổng cộng')
  ) {
    return true;
  }
  if (/^[📍📞👤📝🕒💰🏷️]/.test(s)) return true;
  return false;
}

export function extractCustomizationsFromLines(lines: string[]): {
  customItems: ExtractedCustomization[];
  remainingLines: string[];
} {
  if (!lines || lines.length === 0) return { customItems: [], remainingLines: [] };
  const customItems: ExtractedCustomization[] = [];
  const remainingLines: string[] = [];
  let inCustomSection = false;

  const storeCusts =
    resolveSymbol<Array<{ type?: string; title?: string; name?: string }>>('tenantCustomizations') ||
    [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? '';
    const line = String(rawLine || '').trim();
    if (!line) continue;

    const isCustomHeader =
      line.includes('口味設定') ||
      line.includes('客製化設定') ||
      line.includes('口味調整') ||
      line.includes('Tùy chọn khẩu vị') ||
      line.includes('Khẩu vị');

    if (isCustomHeader) {
      const colonIdx = line.indexOf('：') !== -1 ? line.indexOf('：') : line.indexOf(':');
      const inlinePart = colonIdx !== -1 ? line.substring(colonIdx + 1).trim() : '';

      if (inlinePart) {
        const parts = inlinePart
          .split(/[・·|,]\s*|\s+[・·|]\s+/)
          .map((p) => p.trim())
          .filter(Boolean);
        const radioGroups = storeCusts.filter((g) => g && (g.type === 'radio' || !g.type));
        const targetGroups = radioGroups.length === parts.length ? radioGroups : storeCusts;

        parts.forEach((part, idx) => {
          const pColon = part.indexOf('：') !== -1 ? part.indexOf('：') : part.indexOf(':');
          if (pColon !== -1) {
            const lbl = part
              .substring(0, pColon)
              .replace(/^[✦•\-*●]\s*/, '')
              .replace(/選擇|調整/g, '')
              .trim();
            const val = part.substring(pColon + 1).trim();
            customItems.push({ label: lbl, value: val });
          } else if (targetGroups.length > 0 && targetGroups[idx]) {
            const group = targetGroups[idx]!;
            const cleanTitle = (group.title || group.name || '')
              .replace(/^[✦•\-*●]\s*/, '')
              .replace(/選擇|調整/g, '')
              .replace(/\(朝天椒\)/g, '')
              .replace(/（朝天椒）/g, '')
              .trim();
            customItems.push({ label: cleanTitle || '', value: part });
          } else {
            customItems.push({ label: '', value: part });
          }
        });
      }
      inCustomSection = true;
      continue;
    }

    const isBullet =
      line.startsWith('•') || line.startsWith('-') || line.startsWith('*') || line.startsWith('●');
    if (inCustomSection && isBullet) {
      const cleanBullet = line.replace(/^[•\-*●]\s*/, '');
      const bColon =
        cleanBullet.indexOf('：') !== -1 ? cleanBullet.indexOf('：') : cleanBullet.indexOf(':');
      if (bColon !== -1) {
        const lbl = cleanBullet
          .substring(0, bColon)
          .replace(/^[✦•\-*●]\s*/, '')
          .replace(/選擇|調整/g, '')
          .trim();
        const val = cleanBullet.substring(bColon + 1).trim();
        customItems.push({ label: lbl, value: val });
        continue;
      }
    } else if (
      inCustomSection &&
      (line.includes('訂單內容') ||
        line.includes('Món') ||
        line.startsWith('1份') ||
        line.startsWith('2份') ||
        line.startsWith('3份') ||
        line.startsWith('4份') ||
        line.startsWith('5份') ||
        Boolean(line.match(/^\d+\s*份\s*[xX×]/)) ||
        line.includes('用餐方式') ||
        line.includes('取餐時間') ||
        line.startsWith('['))
    ) {
      inCustomSection = false;
    }

    remainingLines.push(rawLine);
  }

  return { customItems, remainingLines };
}

export function renderCustomizationsHtml(customItems: ExtractedCustomization[]): string {
  if (!customItems || customItems.length === 0) return '';
  const lang = resolveSymbol<string>('currentLang') || 'zh-TW';
  const tFn = resolveSymbol<(k: string) => string>('t');
  const title =
    (typeof tFn === 'function' ? tFn('customizationSettings') : null) ||
    (lang === 'vi' ? 'Tùy chọn khẩu vị' : '客製化設定');
  const posSvg = resolveSymbol<{ sliders?: string }>('POS_SVG');
  const svgIcon =
    posSvg?.sliders ||
    `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:6px;">
      <line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line>
      <line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line>
      <line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line>
      <line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line>
      <line x1="17" y1="16" x2="23" y2="16"></line>
    </svg>
  `;

  const itemsHtml = customItems
    .map((it) => {
      const lbl = escapeHtmlSafe(it.label);
      const val = escapeHtmlSafe(it.value);
      if (lbl) {
        return `<div class="pos-custom-item"><b class="pos-custom-label">${lbl}：</b><span class="pos-custom-value">${val}</span></div>`;
      }
      return `<div class="pos-custom-item"><span class="pos-custom-value">${val}</span></div>`;
    })
    .join('');

  return `
    <div class="pos-custom-settings-card">
      <div class="pos-custom-header">
        ${svgIcon}
        <span>${escapeHtmlSafe(title)}</span>
      </div>
      <div class="pos-custom-list">
        ${itemsHtml}
      </div>
    </div>
  `;
}

export function extractFlavorSettings(rawContent: string): {
  flavors: Array<{ label?: string; value: string }>;
  extraIngredients: Array<string | { label?: string; value: string }>;
} | null {
  const legacyAdapter = resolveSymbol<{
    flavors?: (content: string) => Array<string | { label?: string; value: string }>;
  }>('LegacyOrderAdapter');
  const choices = legacyAdapter?.flavors ? legacyAdapter.flavors(rawContent) : [];
  return choices.length ? { flavors: [], extraIngredients: choices } : null;
}

export function extractCustomerChanges(rawContent: string): string[] | null {
  if (!rawContent) return null;
  const lines = String(rawContent).split('\n');
  const changes: string[] = [];
  for (const line of lines) {
    const l = line.trim();
    if (
      l.includes('【顧客換單】') ||
      l.includes('【換單】') ||
      l.includes('【Đổi món】') ||
      l.includes('【Thay đổi】')
    ) {
      const text = l.replace(/.*【(?:顧客換單|換單|Đổi món|Thay đổi)】[：:]\s*/, '').trim();
      if (text) changes.push(text);
    }
  }
  return changes.length > 0 ? changes : null;
}

export function toggleRawOrderViewer(orderKey: string): void {
  const body = document.getElementById(`raw-order-body-${orderKey}`);
  const btn = document.getElementById(`raw-order-toggle-btn-${orderKey}`);
  const textSpan = document.getElementById(`raw-order-btn-text-${orderKey}`);
  if (!body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'block' : 'none';
  if (btn) {
    btn.classList.toggle('expanded', isHidden);
  }
  if (textSpan) {
    textSpan.innerText = isHidden ? tr('hideRawOrder') : tr('viewRawOrder');
  }
}

export async function copyRawOrderContent(orderKey: string): Promise<void> {
  const pre = document.getElementById(`raw-order-text-${orderKey}`);
  const copyBtn = document.getElementById(`raw-order-copy-btn-${orderKey}`);
  if (!pre) return;
  const text = pre.innerText || '';
  try {
    await navigator.clipboard.writeText(text);
    if (copyBtn) {
      const originalHtml = copyBtn.innerHTML;
      const tFn = resolveSymbol<(k: string) => string>('t');
      const successText = (typeof tFn === 'function' && tFn('copySuccess')) || '已複製';
      const posSvg = resolveSymbol<{ check?: string }>('POS_SVG');
      const checkIcon = posSvg?.check || '';
      copyBtn.innerHTML = `${checkIcon}<span>${escapeHtmlSafe(successText)}</span>`;
      setTimeout(() => {
        copyBtn.innerHTML = originalHtml;
      }, 2000);
    }
  } catch (err) {
    console.error('Failed to copy raw order: ', err);
  }
}

export function extractBundleFromItem(
  it: Record<string, unknown> | null | undefined
): ExtractedBundleInfo | null {
  if (!it) return null;
  let bData: unknown = it.bundleData;
  if (!bData && it.bundle_snapshot_json) {
    try {
      bData =
        typeof it.bundle_snapshot_json === 'string'
          ? JSON.parse(it.bundle_snapshot_json)
          : it.bundle_snapshot_json;
    } catch {
      // Ignore parse error.
    }
  }
  if (!bData && it.bundleSelections) {
    try {
      bData =
        typeof it.bundleSelections === 'string'
          ? JSON.parse(it.bundleSelections)
          : it.bundleSelections;
    } catch {
      // Ignore parse error.
    }
  }

  if (bData && typeof bData === 'object') {
    const asObj = bData as { portions?: StructuredBundlePortion[] };
    const portions = Array.isArray(asObj.portions)
      ? asObj.portions
      : Array.isArray(bData)
        ? (bData[0] as { groups?: unknown } | undefined)?.groups
          ? (bData as StructuredBundlePortion[])
          : [{ groups: bData as StructuredBundlePortion['groups'] }]
        : null;
    if (portions && portions.length > 0) {
      return {
        isStructured: true,
        portions,
      };
    }
  }

  // If item comes from structured order_items and explicitly has no bundle snapshot,
  // do not parse regular customizations as a bundle
  if (
    (it.bundle_snapshot_json === null || it.bundle_snapshot_json === undefined) &&
    (it.bundleSelections === null || it.bundleSelections === undefined) &&
    !it.bundleData &&
    it.baseOptions !== undefined &&
    it.baseOptions !== null
  ) {
    return null;
  }

  if (it.options) {
    const lines = String(it.options)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const parsedGroups: BundleTextGroup[] = [];
    const remainingOptions: string[] = [];

    // Regular customization / modifier categories that are NEVER bundle groups
    const modifierCategoryPattern =
      /^(?:第\s*[一二三四五六七八九十\d]+\s*份|Phần\s*\d+|辣度|甜度|冰塊|溫度|客製化|客製設定|配料|加料|選項|備註|Ghi chú|Khẩu vị|Hương vị|Độ cay|Đường|Đá|Topping)$/i;

    lines.forEach((line) => {
      const cleanLine = line.replace(/^[↳\-+•*]\s*/, '').trim();

      if (/^(?:第\s*[一二三四五六七八九十\d]+\s*份|Phần\s*\d+)\s*[:：]/i.test(cleanLine)) {
        remainingOptions.push(line);
        return;
      }

      const m = cleanLine.match(
        /^(?:(第\s*[一二三四五六七八九十\d]+\s*份|Phần\s*\d+)\s+)?([^：:\n]+)[：:]\s*(.+)$/
      );
      if (m && m[2] && m[3]) {
        const portionLabel = (m[1] || '').trim();
        const groupName = m[2].trim();
        const itemsStr = m[3].trim();

        if (modifierCategoryPattern.test(groupName)) {
          remainingOptions.push(line);
          return;
        }

        const rawItems = itemsStr
          .split(/[、,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        let hasBundleSignals = false;

        const groupItems = rawItems.map((rawIt) => {
          const addMatch = rawIt.match(/(?:\(\s*\+\s*\$|\+\s*\$)(\d+(?:\.\d+)?)/);
          const surcharge = addMatch ? Number(addMatch[1]) || 0 : 0;
          const cleanName = rawIt.replace(/\s*\(\s*\+\s*\$\d+(?:\.\d+)?\s*\)/, '').trim();
          const trailingQty = cleanName.match(/^(.+?)\s*[xX*]\s*(\d+)$/);
          const leadingQty = cleanName.match(/^(\d+)\s*[xX*]\s*(.+)$/);
          const qMatch = trailingQty || leadingQty;
          const name = trailingQty
            ? (trailingQty[1] ?? cleanName)
            : leadingQty
              ? (leadingQty[2] ?? cleanName)
              : cleanName;
          const qty = trailingQty
            ? Number(trailingQty[2]) || 1
            : leadingQty
              ? Number(leadingQty[1]) || 1
              : 1;
          if (qMatch || surcharge > 0) {
            hasBundleSignals = true;
          }
          return { name, quantity: qty, surcharge };
        });

        const isKnownBundleGroup =
          /^(?:主餐|副餐|附餐|副食|點心|配菜|飲料|搭配|組合|套餐|Combo|Bundle|Group|Món chính|Món phụ|Đồ uống)/i.test(
            groupName
          );

        if (hasBundleSignals || isKnownBundleGroup) {
          parsedGroups.push({
            portionLabel,
            groupName,
            items: groupItems,
          });
          return;
        }
      }

      remainingOptions.push(line);
    });

    if (parsedGroups.length > 0) {
      return {
        isStructured: false,
        textGroups: parsedGroups,
        remainingOptionsStr: remainingOptions.join('\n'),
      };
    }
  }

  return null;
}

export function renderBundleComponentsHtml(
  bundleInfo: ExtractedBundleInfo | null | undefined,
  portionExtras: Map<number, { content?: string; print?: string }> = new Map()
): string {
  if (!bundleInfo) return '';
  const tFn = resolveSymbol<(k: string, p?: Record<string, string | number>) => string>('t');
  const bundleTitle = (typeof tFn === 'function' && tFn('bundleSelectionsTitle')) || '套餐組合內容';
  const groupFallback = (typeof tFn === 'function' && tFn('bundleGroupFallback')) || '搭配';
  const posSvg = resolveSymbol<{ bundle?: string }>('POS_SVG');
  const bundleIcon = posSvg?.bundle || '';

  let listHtml = '';

  if (bundleInfo.isStructured && bundleInfo.portions) {
    const portions = bundleInfo.portions;
    listHtml = portions
      .map((p, pIdx) => {
        const pNum = typeof p.portionIndex === 'number' ? p.portionIndex + 1 : pIdx + 1;
        const pPrefix =
          portions.length > 1
            ? typeof tFn === 'function'
              ? tFn('bundlePortionPrefix', { n: pNum })
              : `第 ${pNum} 份`
            : '';
        const groups = p.groups || [];

        const groupsHtml = groups
          .map((g) => {
            const groupName = g.groupName || g.group_name || groupFallback;
            const items = g.items || [];
            if (!items.length) return '';
            const itemsHtml = items
              .map((bi) => {
                const bName = bi.name || bi.item_name || '';
                const bQty = Number(bi.quantity) || 1;
                const bSur =
                  Number(bi.surcharge || 0) +
                  (bi.modifiers || []).reduce((sum, mod) => sum + Number(mod.price || 0), 0);
                const modNames = (bi.modifiers || [])
                  .map((mod) => mod.name)
                  .filter(Boolean)
                  .join('、');
                return `
            <span class="bundle-item-chip">
              <span class="bundle-item-name">${escapeHtmlSafe(bName)}</span>
              ${modNames ? `<span class="bundle-item-modifiers">${escapeHtmlSafe(modNames)}</span>` : ''}
              <span class="bundle-item-qty">x${bQty}</span>
              ${bSur > 0 ? `<span class="bundle-item-surcharge">(+$${bSur * bQty})</span>` : ''}
            </span>
          `;
              })
              .join('');

            return `
          <div class="bundle-group-row">
            <span class="bundle-group-label">${escapeHtmlSafe(groupName)}</span>
            <div class="bundle-group-items">${itemsHtml}</div>
          </div>
        `;
          })
          .join('');

        const heading = pPrefix
          ? `<div class="detail-portion-heading"><span class="portion-badge">${escapeHtmlSafe(pPrefix)}</span></div>`
          : '';
        const extra = portionExtras.get(pNum);
        return `<div class="bundle-portion-block detail-portion-block">${heading}<div class="detail-portion-content">${groupsHtml}${extra?.content || ''}${!groupsHtml && !extra?.content ? '<span class="portion-default-chip">—</span>' : ''}</div>${extra?.print || ''}</div>`;
      })
      .join('');
  } else if (bundleInfo.textGroups) {
    listHtml = bundleInfo.textGroups
      .map((tg) => {
        if (!tg.items?.length) return '';
        const label = tg.portionLabel ? `${tg.portionLabel} ${tg.groupName}` : tg.groupName;
        const itemsHtml = tg.items
          .map(
            (bi) => `
        <span class="bundle-item-chip">
          <span class="bundle-item-name">${escapeHtmlSafe(bi.name)}</span>
          <span class="bundle-item-qty">x${bi.quantity}</span>
          ${bi.surcharge > 0 ? `<span class="bundle-item-surcharge">(+$${bi.surcharge * bi.quantity})</span>` : ''}
        </span>
      `
          )
          .join('');

        return `
        <div class="bundle-group-row">
          <span class="bundle-group-label">${escapeHtmlSafe(label)}</span>
          <div class="bundle-group-items">${itemsHtml}</div>
        </div>
      `;
      })
      .join('');
  }

  if (!listHtml) return '';

  return `
    <div class="bundle-components-container">
      <div class="bundle-components-header">
        ${bundleIcon}
        <span>${escapeHtmlSafe(bundleTitle)}</span>
      </div>
      <div class="bundle-portions-list">
        ${listHtml}
      </div>
    </div>
  `;
}

export function renderReviewNoteHtml(note: unknown, labelKey: string): string {
  if (!String(note ?? '').trim()) return '';
  return `<div class="detail-group-row detail-note-row"><span class="detail-group-label">${escapeHtmlSafe(tr(labelKey))}</span><div class="detail-note-text">${escapeHtmlSafe(note)}</div></div>`;
}

export function renderReviewGroupHtml(group: {
  groupName?: string;
  items?: Array<{ quantity?: number; [key: string]: unknown }>;
}): string {
  if (!group.items?.length) return '';
  const detailView = resolveSymbol<{
    choiceText: (choice: Record<string, unknown>) => string;
    extra: (choice: Record<string, unknown>) => number;
  }>('OrderDetailView');
  const chips = (group.items || [])
    .map((choice) => {
      const value = detailView ? detailView.choiceText({ ...choice, quantity: 1 }) : String(choice.name || '');
      const price = detailView ? detailView.extra(choice) : 0;
      const qty = Number(choice.quantity) || 1;
      return `<span class="mod-chip detail-choice-chip"><span>${escapeHtmlSafe(value)}</span>${qty > 1 ? `<span class="detail-choice-qty">×${escapeHtmlSafe(qty)}</span>` : ''}${price ? `<span class="detail-choice-extra">+$${escapeHtmlSafe(price)}</span>` : ''}</span>`;
    })
    .join('');
  return `<div class="detail-group-row"><span class="detail-group-label">${escapeHtmlSafe(group.groupName || tr('detailOptionGroup'))}</span><div class="detail-group-choices">${chips || '<span class="portion-default-chip">—</span>'}</div></div>`;
}

// Read the explicit legacy portion identifier; never infer ownership from its position.
export function reviewPortionNumber(label: unknown): number | null {
  const value = String(label)
    .replace(/\s/g, '')
    .match(/^(?:第([\d一二三四五六七八九十]+)份|Phần(\d+))$/i);
  if (!value) return null;
  const number = value[1] || value[2];
  if (!number) return null;
  if (/^\d+$/.test(number)) return Number(number) || null;
  const digits = '一二三四五六七八九';
  if (number.includes('十')) {
    const [tens, units] = number.split('十');
    return (tens ? digits.indexOf(tens) + 1 : 1) * 10 + (units ? digits.indexOf(units) + 1 : 0);
  }
  return digits.indexOf(number) + 1 || null;
}

export function renderReviewLegacyPortionContent(portion: { chips: string[] }): string {
  return portion.chips
    .map((chip) => {
      const note = chip.match(/^(?:備註|Ghi chú|Note)\s*[:：]\s*([\s\S]*)$/i);
      return note
        ? renderReviewNoteHtml(note[1], 'detailPortionNote')
        : `<span class="mod-chip">${escapeHtmlSafe(chip)}</span>`;
    })
    .join('');
}

export function renderItemRowHtml(
  it: Record<string, unknown>,
  idx: number,
  orderKey: string
): string {
  let optionsHtml = '';
  const startStickerIndex = typeof it.stickerIndex === 'number' ? it.stickerIndex : idx;
  const itemQty = Math.max(1, parseInt(String(it.quantity ?? ''), 10) || 1);
  const tFn = resolveSymbol<(k: string, p?: Record<string, string | number>) => string>('t');
  const printLabel = (typeof tFn === 'function' && tFn('btnPrintStickerShort')) || '印貼紙';
  const posSvg = resolveSymbol<{ printer?: string }>('POS_SVG');
  const printerIcon = posSvg?.printer || '';
  const printer = getPrinter();
  const canPrintStickers = Boolean(
    printer && typeof printer.getPrintCapabilities === 'function' && printer.getPrintCapabilities().stickers
  );

  const detailLine = it.detailLine as
    | {
        note?: string;
        portions?: Array<{
          portionIndex: number;
          note?: string;
          groups?: Array<{ groupName?: string; items?: Array<{ quantity?: number; [k: string]: unknown }> }>;
        }>;
      }
    | undefined;

  const bundleInfo = detailLine ? null : extractBundleFromItem(it);

  let optsToRender = it.options;
  if (it.baseOptions !== undefined && it.baseOptions !== null) {
    optsToRender = it.baseOptions;
  } else if (bundleInfo && bundleInfo.remainingOptionsStr !== undefined) {
    optsToRender = bundleInfo.remainingOptionsStr;
  }

  const parsePortionCustomizationsFn = resolveSymbol<
    (text: string) => {
      commonChips?: string[];
      portions?: Array<{ label: string; chips: string[] }>;
    } | null
  >('parsePortionCustomizations');

  const parsed =
    !detailLine && optsToRender && typeof parsePortionCustomizationsFn === 'function'
      ? parsePortionCustomizationsFn(String(optsToRender).trim())
      : null;

  const portionExtras = new Map<number, { content?: string; print?: string }>();
  const attachedPortions = new Set<{ label: string; chips: string[] }>();

  const renderStickerButton = ({
    className,
    label,
    title,
    withActionTitle,
    onclickAttr,
  }: {
    className: string;
    label: string;
    title?: string;
    withActionTitle: boolean;
    onclickAttr: string;
  }) => {
    const actionTitleAttr = withActionTitle ? ` data-print-action-title="${escapeHtmlSafe(label)}"` : '';
    const disabledAttr = canPrintStickers ? '' : ' disabled aria-disabled="true"';
    return `<button type="button" class="btn btn-ghost ${className}" data-print-action="stickers"${actionTitleAttr}${disabledAttr} onclick="${onclickAttr}" title="${escapeHtmlSafe(title || label)}"><span class="review-item-print-pill">${printerIcon}<span>${escapeHtmlSafe(label)}</span></span></button>`;
  };

  const renderPortionPrint = (portion: { label: string }, fallbackIndex: number) => {
    const number = reviewPortionNumber(portion.label);
    const stickerIndex = startStickerIndex + (number ? number - 1 : fallbackIndex);
    return renderStickerButton({
      className: 'portion-print-btn',
      label: printLabel,
      title: tr('btnPrintPortion'),
      withActionTitle: false,
      onclickAttr: `if(typeof PrinterService !== 'undefined') PrinterService.printSingleItemSticker('${escapeHtmlSafe(orderKey)}', ${stickerIndex})`,
    });
  };

  if (bundleInfo?.isStructured && bundleInfo.portions && parsed?.portions) {
    parsed.portions.forEach((portion, index) => {
      const number = reviewPortionNumber(portion.label);
      if (
        !number ||
        !bundleInfo.portions!.some(
          (p, i) => (typeof p.portionIndex === 'number' ? p.portionIndex : i) + 1 === number
        )
      ) {
        return;
      }
      const previous = portionExtras.get(number);
      portionExtras.set(number, {
        content: (previous?.content || '') + renderReviewLegacyPortionContent(portion),
        print: previous?.print || renderPortionPrint(portion, index),
      });
      attachedPortions.add(portion);
    });
  }

  const bundleHtml = renderBundleComponentsHtml(bundleInfo, portionExtras);

  if (detailLine) {
    const hasAnyPortionDetails = (detailLine.portions || []).some((p) => {
      const hasGroups = (p.groups || []).some((g) => (g.items || []).length > 0);
      const hasNote = Boolean(p.note && String(p.note).trim());
      return hasGroups || hasNote;
    });
    if (hasAnyPortionDetails) {
      optionsHtml = (detailLine.portions || [])
        .map((p) => {
          const groups = (p.groups || []).map(renderReviewGroupHtml).join('');
          const note = renderReviewNoteHtml(p.note, 'detailPortionNote');
          const label =
            itemQty > 1
              ? `<span class="portion-badge">${escapeHtmlSafe(tr('detailPortion', { n: p.portionIndex + 1 }))}</span>`
              : '';
          if (!label && !groups && !note) return '';
          return `<section class="review-item-portion-row detail-portion-block">${label ? `<div class="detail-portion-heading">${label}</div>` : ''}<div class="detail-portion-content">${groups}${note}${!groups && !note ? '<span class="portion-default-chip">—</span>' : ''}</div></section>`;
        })
        .join('');
    }
  } else if (optsToRender) {
    const rawOpts = String(optsToRender).trim();
    if (parsed && parsed.portions && parsed.portions.length > 0) {
      let commonHtml = '';
      if (parsed.commonChips && parsed.commonChips.length > 0) {
        commonHtml = `<div class="review-item-options">${parsed.commonChips.map((c) => `<span class="mod-chip">${escapeHtmlSafe(c)}</span>`).join('')}</div>`;
      }
      const isChipEmpty = (c: unknown) =>
        !c || ['—', '-', '預設', 'mặc định'].includes(String(c).trim().toLowerCase());
      const hasAnyLegacyDetails = parsed.portions.some((p) =>
        (p.chips || []).some((c) => !isChipEmpty(c))
      );
      let portionsHtml = '';
      if (hasAnyLegacyDetails) {
        portionsHtml = `
        <div class="review-item-portions-container">
          ${parsed.portions
            .map((p, pIdx) => {
              if (attachedPortions.has(p)) return '';
              return `
            <div class="review-item-portion-row detail-portion-block">
              <div class="detail-portion-heading"><span class="portion-badge">${escapeHtmlSafe(p.label)}</span></div>
              <div class="portion-chips-wrap detail-legacy-lines">
                ${p.chips.length > 0 ? renderReviewLegacyPortionContent(p) : '<span class="portion-default-chip">—</span>'}
              </div>
              ${renderPortionPrint(p, pIdx)}
            </div>
          `;
            })
            .join('')}
        </div>
      `;
      }
      optionsHtml = commonHtml + portionsHtml;
    } else if (rawOpts) {
      const splitOpts = rawOpts
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (splitOpts.length > 0) {
        optionsHtml = `<div class="review-item-options">${splitOpts
          .map((opt) => {
            const isNote =
              opt.startsWith('備註') || opt.startsWith('Ghi chú') || opt.startsWith('Note');
            const chipCls = isNote ? 'mod-chip mod-chip-note' : 'mod-chip';
            return `<span class="${chipCls}">${escapeHtmlSafe(opt)}</span>`;
          })
          .join('')}</div>`;
      }
    }
  }

  let noteHtml = '';
  if (detailLine?.note) {
    noteHtml = renderReviewNoteHtml(detailLine.note, 'detailItemNote');
  } else if (!detailLine && it.note) {
    const remaining =
      printer && typeof printer.remainingItemNote === 'function'
        ? printer.remainingItemNote(optsToRender, it.note)
        : (bundleHtml + optionsHtml).includes('detail-note-row') ||
            optionsHtml.includes('mod-chip-note')
          ? ''
          : String(it.note).trim();
    if (remaining) {
      noteHtml = renderReviewNoteHtml(remaining, 'detailItemNote');
    }
  }

  let displayPrice = it.price as string | number | undefined;
  const lookupItemPriceFn = resolveSymbol<(name: string) => number | null>('lookupItemPrice');
  if (
    (!displayPrice || displayPrice === '—') &&
    it.name &&
    typeof lookupItemPriceFn === 'function'
  ) {
    const lp = lookupItemPriceFn(String(it.name));
    const qty = Math.max(1, Number(it.quantity) || 1);
    if (lp != null) displayPrice = `$${Number(lp) * qty}`;
  }
  const isEmptyPrice = !displayPrice || displayPrice === '—';

  const mainPrintLabel =
    itemQty > 1 && typeof tFn === 'function'
      ? tFn('btnPrintAllPortionsShort', { n: itemQty })
      : printLabel;
  const mainPrintAction =
    itemQty > 1
      ? `if(typeof PrinterService !== 'undefined') PrinterService.printItemRangeStickers('${escapeHtmlSafe(orderKey)}', ${startStickerIndex}, ${itemQty}, '${escapeHtmlSafe(it.name)}')`
      : `if(typeof PrinterService !== 'undefined') PrinterService.printSingleItemSticker('${escapeHtmlSafe(orderKey)}', ${startStickerIndex})`;

  return `
    <div class="review-item-row" id="review-item-${escapeHtmlSafe(orderKey)}-${idx}">
      <div class="review-item-header">
        <div class="review-item-name"><span class="review-item-qty-badge">${itemQty}×</span><span class="review-item-name-text">${escapeHtmlSafe(it.name)}</span></div>
        <div class="review-item-meta-right">
          <span class="review-item-price ${isEmptyPrice ? 'is-empty' : ''}">${escapeHtmlSafe(displayPrice || '—')}</span>
          ${renderStickerButton({
            className: 'review-item-print-btn',
            label: mainPrintLabel,
            title: mainPrintLabel,
            withActionTitle: true,
            onclickAttr: mainPrintAction,
          })}
        </div>
      </div>
      ${bundleHtml}
      ${optionsHtml}
      ${noteHtml}
    </div>
  `;
}

export function getLegacyOrderReviewData(order: LiveOrderLike | null | undefined): LegacyOrderReviewData {
  const raw = String(order?.content || '');
  if (order?.reason === 'Đơn qua tin nhắn') {
    return {
      raw,
      messageOnly: true,
      orderKey: order?.key || '',
      items: [],
      customerChanges: [],
      flavorData: null,
      noteText: '',
    };
  }

  const orderKey = order?.key || '';
  const printer = getPrinter();
  let allParsedItems: Array<Record<string, unknown>> | null =
    printer && typeof printer.parseOrderItems === 'function'
      ? (printer.parseOrderItems(
          order as unknown as import('../printer').PrinterOrderContext,
          false
        ) as unknown as Array<Record<string, unknown>>)
      : null;

  if (allParsedItems && Array.isArray(allParsedItems)) {
    allParsedItems = allParsedItems.filter((it) => it && it.name && !isOrderMetadataText(it.name));
    let stickerIndex = 0;
    allParsedItems = allParsedItems.map((item) => {
      const result = { ...item, stickerIndex };
      stickerIndex += Math.max(1, parseInt(String(item.quantity ?? ''), 10) || 1);
      return result;
    });
  }

  const customerChanges = extractCustomerChanges(raw) || [];
  let flavorData = extractFlavorSettings(raw);
  if (
    (!flavorData || (flavorData.flavors.length === 0 && flavorData.extraIngredients.length === 0)) &&
    Array.isArray(order?.customizations) &&
    order.customizations.length > 0
  ) {
    const valid = order.customizations.filter((c) => c && (c.value || c.name));
    if (valid.length > 0) {
      flavorData = {
        flavors: valid.map((c) => ({
          label: c.label || c.title || c.group_title || '',
          value: c.value || c.name || '',
        })),
        extraIngredients: [],
      };
    }
  }

  let noteText = (order?.note || '').trim();
  // Guard: Never display sold-out items as customer notes in order review
  if (order?.reason === '口味售完' || order?.reason?.startsWith('賣完了：')) {
    const soldItems = (
      order.reason.startsWith('賣完了：')
        ? order.reason.replace('賣完了：', '')
        : order.note || ''
    )
      .split(/[,、]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (
      soldItems.length > 0 &&
      (soldItems.includes(noteText) ||
        noteText.split(/[,、]/).every((s) => soldItems.includes(s.trim())))
    ) {
      noteText = '';
    }
  }
  if (!noteText && raw) {
    const m = raw.match(
      /^(?:[ \t]*📝[ \t]*(?:總備註|顧客備註|備註|Ghi chú(?: toàn đơn)?)?|[ \t]*(?:總備註|顧客備註|Ghi chú toàn đơn))\s*[:：][ \t]*([^\n]+)/mi
    );
    if (m && m[1]) {
      noteText = m[1].trim();
    }
  }

  return {
    raw,
    messageOnly: false,
    orderKey,
    items: allParsedItems || [],
    customerChanges,
    flavorData,
    noteText,
  };
}

export function formatContentHtml(order: LiveOrderLike): string {
  const detailView = resolveSymbol<{
    isSnapshot: (snapshot: unknown) => boolean;
    printItems: (snapshot: unknown, expand?: boolean) => Array<Record<string, unknown>>;
    choices: (groups: unknown) => Array<{ label: string; value: string }>;
  }>('OrderDetailView');

  if (detailView && detailView.isSnapshot(order?.detailSnapshot)) {
    const snapshot = order.detailSnapshot as {
      rounds: Array<{
        roundNumber: number;
        legacyContent?: string;
        groups?: unknown;
        note?: string;
      }>;
    };
    const items = detailView.printItems(snapshot, false);
    let stickerIndex = 0;
    items.forEach((i) => {
      i.stickerIndex = stickerIndex;
      stickerIndex += Number(i.quantity) || 1;
    });
    return snapshot.rounds
      .slice()
      .reverse()
      .map((round) => {
        const heading =
          snapshot.rounds.length > 1
            ? `<div class="round-section-header">${escapeHtmlSafe(tr('detailRound', { n: round.roundNumber }))}</div>`
            : '';
        if (round.legacyContent !== undefined) {
          return `<section class="round-section-block">${heading}<div>${escapeHtmlSafe(tr('detailLegacy'))}</div><div class="review-content-raw" style="white-space:pre-wrap">${escapeHtmlSafe(round.legacyContent)}</div></section>`;
        }
        const choices = detailView.choices(round.groups);
        const chips = choices
          .map(
            (c) =>
              `<span class="flavor-chip"><span class="flavor-label">${escapeHtmlSafe(c.label)}:</span><strong class="flavor-val">${escapeHtmlSafe(c.value)}</strong></span>`
          )
          .join('');
        const note = renderReviewNoteHtml(round.note, 'detailRoundNote');
        const options =
          chips || note
            ? `<div class="flavor-custom-card"><div class="flavor-chips-grid">${chips}</div>${note}</div>`
            : '';
        return `<section class="round-section-block">${heading}${options}${items
          .filter((i) => i.round_number === round.roundNumber)
          .map((i) => renderItemRowHtml(i, items.indexOf(i), order.key))
          .join('')}</section>`;
      })
      .join('');
  }

  const {
    raw,
    messageOnly,
    orderKey,
    items: allParsedItems,
    customerChanges,
    flavorData,
    noteText,
  } = getLegacyOrderReviewData(order);
  if (messageOnly) return `<div class="review-content-raw">${escapeHtmlSafe(raw)}</div>`;

  const tFn = resolveSymbol<(k: string, p?: Record<string, string | number>) => string>('t');
  const posSvg = resolveSymbol<{ flame?: string; note?: string; dineIn?: string }>('POS_SVG') || {};

  let changeHtml = '';
  if (customerChanges && customerChanges.length > 0) {
    const changeTitle =
      (typeof tFn === 'function' && tFn('customerChangeTitle')) || '顧客換單 / 特殊需求';
    changeHtml = `
      <div class="customer-change-card">
        <div class="customer-change-header">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:4px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
          <span>${escapeHtmlSafe(changeTitle)}</span>
        </div>
        <div class="customer-change-body">
          ${customerChanges.map((c) => `<div class="customer-change-line">${escapeHtmlSafe(c)}</div>`).join('')}
        </div>
      </div>
    `;
  }

  let flavorHtml = '';
  if (flavorData || noteText) {
    const flameIcon = posSvg.flame || '';
    const noteIcon = posSvg.note || '';
    const flavorTitle = (typeof tFn === 'function' && tFn('flavorTitle')) || '口味與客製設定';
    const noteTitle = (typeof tFn === 'function' && tFn('customerNoteLabel')) || '顧客備註';
    const optLabelFallback =
      (typeof tFn === 'function' && (tFn('extraIngredientLabel') || tFn('labelTopping'))) || '配料';

    let chipsHtml = '';
    if (flavorData) {
      const chips = [
        ...flavorData.flavors.map(
          (f) => `
          <span class="flavor-chip">
            ${f.label ? `<span class="flavor-label">${escapeHtmlSafe(f.label)}:</span>` : ''}
            <strong class="flavor-val">${escapeHtmlSafe(f.value)}</strong>
          </span>
        `
        ),
        ...flavorData.extraIngredients.map((e) => {
          const lbl = typeof e === 'object' && e && e.label ? e.label : optLabelFallback;
          const val = typeof e === 'object' && e && e.value ? e.value : String(e);
          return `
            <span class="flavor-chip extra-chip">
              <span class="flavor-label">${escapeHtmlSafe(lbl)}:</span>
              <strong class="flavor-val">${escapeHtmlSafe(val)}</strong>
            </span>
          `;
        }),
      ].join('');

      chipsHtml = `<div class="flavor-chips-grid">${chips}</div>`;
    }

    let noteRowHtml = '';
    if (noteText) {
      const cleanNote = noteText.replace(/^["“”']+|["“”']+$/g, '').trim();
      noteRowHtml = `
        <div class="flavor-card-note order-note-alert ${flavorData ? 'has-flavors' : 'note-only'}">
          <span class="flavor-note-label order-note-alert-header">${noteIcon}<span>${escapeHtmlSafe(noteTitle)}：</span></span>
          <span class="flavor-note-val order-note-alert-body">“${escapeHtmlSafe(cleanNote)}”</span>
        </div>
      `;
    }

    const headerIcon = flavorData ? flameIcon : noteIcon;
    const headerTitle = flavorData ? flavorTitle : noteTitle;

    flavorHtml = `
      <div class="flavor-custom-card">
        ${
          flavorData
            ? `
          <div class="flavor-card-header">
            ${headerIcon}
            <span>${escapeHtmlSafe(headerTitle)}</span>
          </div>
        `
            : ''
        }
        ${chipsHtml}
        ${noteRowHtml}
      </div>
    `;
  }

  const hasMultiRound = raw.includes('[第') || raw.includes('[Đợt');
  let contentHtml = '';

  if (hasMultiRound && allParsedItems && allParsedItems.length > 0) {
    const roundMap = new Map<string, Array<{ item: Record<string, unknown>; globalIdx: number }>>();
    allParsedItems.forEach((it, idx) => {
      const rdHeader =
        String(it.round || '') || (typeof tFn === 'function' ? tFn('roundBlockInitial') : 'Đợt 1');
      if (!roundMap.has(rdHeader)) {
        roundMap.set(rdHeader, []);
      }
      roundMap.get(rdHeader)!.push({ item: it, globalIdx: idx });
    });

    const rounds = Array.from(roundMap.entries()).map(([header, itemsList]) => ({
      header,
      itemsList,
    }));

    const getRoundNum = (rd: { header: string }, fallbackIdx: number) => {
      const m = (rd.header || '').match(/(?:第\s*(\d+)\s*輪|Đợt\s*(\d+))/i);
      if (m) {
        return parseInt(m[1] || m[2] || '', 10);
      }
      return fallbackIdx + 1;
    };

    rounds.sort((a, b) => getRoundNum(b, 0) - getRoundNum(a, 0));

    contentHtml = rounds
      .map((rd, idx) => {
        const isLatest = rounds.length > 1 && idx === 0;
        const headerText = rd.header
          ? rd.header.replace(/^\[/, '').replace(/\]$/, '')
          : idx === 0
            ? tr('roundBlockInitial')
            : tr('roundBlockTitle', { n: idx + 1 });

        const itemsHtml = rd.itemsList
          .map((entry) => renderItemRowHtml(entry.item, entry.globalIdx, orderKey))
          .join('');

        return `
        <div class="round-section-block ${isLatest ? 'round-section-latest' : ''}">
          <div class="round-section-header">
            <span class="round-title">${posSvg.dineIn || ''}${escapeHtmlSafe(headerText)}</span>
            ${isLatest ? `<span class="round-latest-badge">${tr('roundBlockLatest')}</span>` : ''}
          </div>
          <div class="round-items-container">
            ${itemsHtml}
          </div>
        </div>
      `;
      })
      .join('');
  } else if (allParsedItems && allParsedItems.length > 0) {
    contentHtml = `
      <div class="review-items-list">
        ${allParsedItems.map((it, idx) => renderItemRowHtml(it, idx, orderKey)).join('')}
      </div>
    `;
  } else {
    const lines = raw
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '' && !isOrderMetadataText(l));

    if (lines.length === 0) return '<div class="review-content-empty">-</div>';

    contentHtml = `
      <div class="review-items-list-raw">
        ${lines
          .map((line) => {
            const text = line.trimStart();
            const isSub =
              text.startsWith('-') ||
              text.startsWith('•') ||
              text.startsWith('↳') ||
              text.startsWith('－');
            return `<div class="${isSub ? 'review-raw-sub' : 'review-raw-item'}">${escapeHtmlSafe(line)}</div>`;
          })
          .join('')}
      </div>
    `;
  }

  return `<div class="review-content-card">${changeHtml}${flavorHtml}${contentHtml}</div>`;
}
