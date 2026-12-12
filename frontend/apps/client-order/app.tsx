import { createRoot, type Root } from 'react-dom/client';
import { CircuitBreaker } from './components/CircuitBreaker';
import { CustomizationModalV2, type ClientLocale, type CustomizationModalV2Props } from './components/CustomizationModalV2';
import { CartCheckoutSheetV2, type CartCheckoutSheetV2Props } from './components/CartCheckoutSheetV2';
import type { PricingBridge } from './core/pricing-bridge';
import type { CanonicalCatalog } from './core/types';

export interface ClientOrderV2MountOptions {
  container: HTMLElement;
  tenantId: string;
  workerBase: string;
  locale: ClientLocale;
  catalog: CanonicalCatalog;
  pricingBridge: PricingBridge;
  modalProps?: Omit<CustomizationModalV2Props, 'locale' | 'catalog' | 'pricingBridge'>;
  checkoutProps?: Omit<CartCheckoutSheetV2Props, 'locale' | 'catalog' | 'pricingBridge'>;
  onCircuitBreakerTrip?: (error: Error, stage: string) => void;
}

export function mountClientOrderV2(options: ClientOrderV2MountOptions): { unmount: () => void } {
  const root: Root = createRoot(options.container);
  root.render(
    <CircuitBreaker
      tenantId={options.tenantId}
      workerBase={options.workerBase}
      stage="client_order_v2_root"
      onTrip={options.onCircuitBreakerTrip}
    >
      {options.modalProps && (
        <CustomizationModalV2
          {...options.modalProps}
          locale={options.locale}
          catalog={options.catalog}
          pricingBridge={options.pricingBridge}
        />
      )}
      {options.checkoutProps && (
        <CartCheckoutSheetV2
          {...options.checkoutProps}
          locale={options.locale}
          catalog={options.catalog}
          pricingBridge={options.pricingBridge}
        />
      )}
    </CircuitBreaker>
  );

  return {
    unmount() {
      root.unmount();
    },
  };
}
