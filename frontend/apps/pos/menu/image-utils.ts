import { translatePos, type PosLocale } from '@shared/i18n/pos-dictionary';

export async function readMenuImageAsWebp(
  file: File,
  maxDim = 600,
  quality = 0.85,
  locale: PosLocale = 'zh-TW'
): Promise<string> {
  const failMsg = translatePos(locale, 'imageLoadFail');
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(failMsg));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(failMsg));
    img.src = source;
  });
  const scale = Math.min(1, maxDim / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', quality);
}

export function getItemImageUrl(options: {
  categoryId: string;
  itemName: string;
  tenantId: string;
  workerBase: string;
  tenantImageKeys: Set<string> | null;
  unifiedImageKey?: ((catId: string, itemName: string) => string | null) | null;
}): string | null {
  const { categoryId, itemName, tenantId, workerBase, tenantImageKeys, unifiedImageKey } = options;
  if (!itemName) return null;
  const resolvedTenant = tenantId || 'benmi';
  const canonicalProduct = unifiedImageKey?.(categoryId, itemName) ?? null;
  if (canonicalProduct && (!tenantImageKeys || tenantImageKeys.has(canonicalProduct))) {
    return `${workerBase}/api/image?tenant_id=${encodeURIComponent(resolvedTenant)}&name=${encodeURIComponent(canonicalProduct)}`;
  }
  const key = `${categoryId}_${itemName}`;
  if (tenantImageKeys && (tenantImageKeys.has(key) || tenantImageKeys.has(itemName))) {
    const resolvedName = tenantImageKeys.has(key) ? key : itemName;
    return `${workerBase}/api/image?tenant_id=${encodeURIComponent(resolvedTenant)}&name=${encodeURIComponent(resolvedName)}`;
  }
  return null;
}
