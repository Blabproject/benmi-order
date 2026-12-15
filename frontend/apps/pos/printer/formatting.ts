import type {
  LabelDimensions,
  PrinterBundleData,
  PrinterBundlePortion,
  PrinterOptionEntry,
  PrinterOptionObject,
  PrinterStationConfig,
} from './types';

export interface OrderCodeFormatter {
  format: (value: string) => string;
}

export function formatOrderCode(
  value: string | undefined | null,
  orderCodeApi?: OrderCodeFormatter | null
): string {
  const raw = String(value ?? '');
  if (orderCodeApi && typeof orderCodeApi.format === 'function') {
    return orderCodeApi.format(raw);
  }
  return raw;
}

export function resolveLabelDimensions(config: Partial<PrinterStationConfig> = {}): LabelDimensions {
  const preset = config.tspl_label_size || '100x150';
  const dpi: 203 | 300 = parseInt(String(config.tspl_dpi ?? ''), 10) === 300 ? 300 : 203;
  const xOffsetMm = Number(config.tspl_x_offset_mm) || 0;
  const yOffsetMm = Number(config.tspl_y_offset_mm) || 0;

  let widthMm = 100;
  let heightMm = 150;

  if (preset === '100x150') {
    widthMm = 100;
    heightMm = 150;
  } else if (preset === '76x130') {
    widthMm = 76;
    heightMm = 130;
  } else if (preset === '50x30') {
    widthMm = 50;
    heightMm = 30;
  } else if (preset === '40x30') {
    widthMm = 40;
    heightMm = 30;
  } else if (preset === 'custom') {
    widthMm = parseInt(String(config.tspl_custom_width_mm ?? ''), 10) || 100;
    heightMm = parseInt(String(config.tspl_custom_height_mm ?? ''), 10) || 150;
  }

  return { widthMm, heightMm, dpi, xOffsetMm, yOffsetMm };
}

export function stripPrintOptionSurcharges(value: unknown): string {
  // Only remove price annotations from printed options; preserve quantities and notes.
  return String(value).replace(/[ \t]*[（(]\s*\+\s*\$\s*\d[\d,]*(?:\.\d+)?\s*[)）]/g, '').trim();
}

// Keep in sync with backend utils/order-item-notes; the contract tests cover both runtimes.
export function itemNoteKey(value: unknown, labeledOnly = false): string | null {
  let text = String(value || '').trim();
  const portion = text.match(/^(第\s*[\d一二三四五六七八九十]+\s*份|Phần\s*\d+)\s*[:：]\s*/i);
  if (portion) text = text.slice(portion[0].length);
  const label = text.match(/^(?:備註|Ghi chú|Note)\s*[:：]\s*/i);
  if (labeledOnly && !label) return null;
  if (label) text = text.slice(label[0].length);
  const portionGroup = portion?.[1] ?? '';
  const portionId = portionGroup
    ? portionGroup.match(/\d+/)?.[0] || portionGroup.replace(/\s/g, '')
    : '';
  return `${portionId}:${text.trim().normalize('NFC')}`;
}

export function remainingItemNote(rawOptions: unknown, note: unknown): string {
  let options = rawOptions;
  if (typeof options === 'string') {
    const text = options;
    try {
      options = JSON.parse(text);
    } catch {
      options = text.split('\n');
    }
  }
  const represented = new Set(
    (Array.isArray(options) ? options : [])
      .map((option) =>
        itemNoteKey(
          typeof option === 'string'
            ? option
            : (option as PrinterOptionObject | null)?.choice ||
                (option as PrinterOptionObject | null)?.name ||
                '',
          true
        )
      )
      .filter((key): key is string => key !== null)
  );
  return String(note || '')
    .trim()
    .split(/\s*\|\s*(?=(?:第\s*[\d一二三四五六七八九十]+\s*份|Phần\s*\d+)\s*[:：])/i)
    .filter((entry) => {
      const key = itemNoteKey(entry);
      return Boolean(entry) && key !== null && !represented.has(key);
    })
    .join(' | ');
}

export function resolveOptionIdToName(
  val: unknown,
  optionIdMap?: Map<string, string> | null
): string {
  if (!val || typeof val !== 'string') return val as string;
  const trimmed = val.trim();
  if (optionIdMap && optionIdMap.has(trimmed)) {
    return optionIdMap.get(trimmed) ?? trimmed;
  }
  return trimmed;
}

export function extractOptionPrintText(option: PrinterOptionEntry | unknown): string {
  if (typeof option === 'string') return option;
  if (!option || typeof option !== 'object') return '';
  const entry = option as PrinterOptionObject;
  // Snapshot-projected selected_options carry { label, value, choice: "label: value" }.
  if (entry.value != null && entry.label != null) {
    const portionMatch = String(entry.choice || '').match(/^(第(?:\d+|[一二三四五六七八九十]+)份[：:]\s*)/);
    return `${portionMatch ? portionMatch[1] : ''}${entry.value}`;
  }
  return String(entry.choice || entry.name || '');
}

export function formatPrintOptions(
  value: unknown,
  optionIdMap?: Map<string, string> | null
): string {
  if (!value) return '';
  const resolveText = (text: string): string => resolveOptionIdToName(text, optionIdMap);

  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return formatPrintOptions(parsed, optionIdMap);
      // JSON scalar strings/numbers can be the literal display name of an option.
      return resolveText(stripPrintOptionSurcharges(value));
    } catch {
      const stripped = stripPrintOptionSurcharges(value);
      const parts = stripped
        .split(/[、,，]+/)
        .map((s) => resolveText(s.trim()))
        .filter(Boolean);
      return [...new Set(parts)].join('、');
    }
  }

  if (Array.isArray(value)) {
    const portionGroups: Record<string, string[]> = {};
    const otherOptions: string[] = [];
    let hasPortions = false;

    value.forEach((option) => {
      let text = extractOptionPrintText(option);
      if (!text) return;
      text = resolveText(text);
      const cleanText = stripPrintOptionSurcharges(text).replace(/^[↳\-+•*]\s*/, '').trim();
      const match = cleanText.match(/^(第(?:\d+|[一二三四五六七八九十]+)份)[：:]\s*(.+)$/);
      if (match && match[1] && match[2]) {
        hasPortions = true;
        const pKey = match[1];
        const bucket = (portionGroups[pKey] ??= []);
        const subChoices = match[2]
          .split(/[、,，]+/)
          .map((s) => resolveText(s.trim()))
          .filter(Boolean);
        subChoices.forEach((sc) => {
          if (!bucket.includes(sc)) bucket.push(sc);
        });
      } else {
        const choices = cleanText
          .split(/[、,，]+/)
          .map((s) => resolveText(s.trim()))
          .filter(Boolean);
        choices.forEach((c) => {
          if (!otherOptions.includes(c)) otherOptions.push(c);
        });
      }
    });

    if (hasPortions) {
      const lines = Object.entries(portionGroups).map(
        ([p, arr]) => `${p}: ${[...new Set(arr)].join('、')}`
      );
      if (otherOptions.length > 0) lines.unshift([...new Set(otherOptions)].join('、'));
      return lines.join('\n');
    }

    const cleaned: string[] = [];
    const seenLegacy = new Set<string>();
    value.forEach((option) => {
      let text = extractOptionPrintText(option);
      text = resolveText(text);
      const clean = stripPrintOptionSurcharges(text);
      if (!clean) return;
      if (option && typeof option === 'object' && (option as PrinterOptionObject).groupId) {
        cleaned.push(clean);
      } else if (!seenLegacy.has(clean)) {
        seenLegacy.add(clean);
        cleaned.push(clean);
      }
    });
    return cleaned.join('、');
  }

  return '';
}

export function parseBundleSnapshotData(value: unknown): PrinterBundleData | PrinterBundlePortion[] | null {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as PrinterBundleData | PrinterBundlePortion[];
    } catch {
      return null;
    }
  }
  return typeof value === 'object' ? (value as PrinterBundleData | PrinterBundlePortion[]) : null;
}

export function extractBundleOptions(
  bundleData: PrinterBundleData | PrinterBundlePortion[] | null | undefined
): Array<{ group: string; choice: string; price: number }> {
  if (!bundleData) return [];
  const portions = Array.isArray((bundleData as PrinterBundleData).portions)
    ? (bundleData as PrinterBundleData).portions!
    : Array.isArray(bundleData)
      ? bundleData
      : null;
  if (!portions || portions.length === 0) return [];

  const result: Array<{ group: string; choice: string; price: number }> = [];
  portions.forEach((p, pIdx) => {
    const pNum = typeof p.portionIndex === 'number' ? p.portionIndex + 1 : pIdx + 1;
    const pPrefix = portions.length > 1 ? `第${pNum}份: ` : '';
    (p.groups || []).forEach((g) => {
      const gName = g.groupName || g.group_name || '配菜';
      const itemsStr = (g.items || [])
        .map((bi) => {
          const bName = bi.name || bi.item_name || '';
          const bQty = Number(bi.quantity) || 1;
          const bQtyStr = bQty > 1 ? ` x${bQty}` : '';
          const bSur =
            Number(bi.surcharge || 0) +
            (bi.modifiers || []).reduce((sum, mod) => sum + Number(mod.price || 0), 0);
          const bSurStr = bSur > 0 ? ` (+$${bSur})` : '';
          const modNames = (bi.modifiers || [])
            .map((mod) => mod.name)
            .filter(Boolean)
            .join('、');
          return `${bName}${bQtyStr}${modNames ? ` (${modNames})` : ''}${bSurStr}`;
        })
        .filter(Boolean)
        .join('、');

      if (itemsStr) {
        result.push({
          group: gName,
          choice: `${pPrefix}${gName}：${itemsStr}`,
          price: 0,
        });
      }
    });
  });
  return result;
}

// Format date as [M/D] (no leading zero) and combine with HH:mm
export function formatShortDateTime(
  timeStr: string | undefined | null,
  createdAt: number | string | undefined | null
): string {
  let month: number | null = null;
  let day: number | null = null;
  if (timeStr) {
    const match = String(timeStr).match(/(?:(\d{4})[-/])?(\d{1,2})[-/](\d{1,2})/);
    if (match && match[2] && match[3]) {
      month = parseInt(match[2], 10);
      day = parseInt(match[3], 10);
    }
  }
  if (!month || !day) {
    let d: Date | null = null;
    if (createdAt) {
      const ms =
        typeof createdAt === 'number'
          ? createdAt
          : new Date(String(createdAt).endsWith('Z') ? createdAt : `${createdAt}Z`).getTime();
      if (!Number.isNaN(ms) && ms > 0) {
        d = new Date(ms);
      }
    }
    if (!d || Number.isNaN(d.getTime())) {
      d = new Date();
    }
    month = d.getMonth() + 1;
    day = d.getDate();
  }

  let cleanTime = String(timeStr || '').match(/\d{1,2}:\d{2}/)?.[0];
  if (!cleanTime) {
    let d: Date | null = null;
    if (createdAt) {
      const ms =
        typeof createdAt === 'number'
          ? createdAt
          : new Date(String(createdAt).endsWith('Z') ? createdAt : `${createdAt}Z`).getTime();
      if (!Number.isNaN(ms) && ms > 0) {
        d = new Date(ms);
      }
    }
    if (!d || Number.isNaN(d.getTime())) {
      d = new Date();
    }
    cleanTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  return `${month}/${day} ${cleanTime}`;
}
