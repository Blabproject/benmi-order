import { AddCategoryModal } from './AddCategoryModal';
import { ItemImageModal } from './ItemImageModal';
import { StockDrawer } from './StockDrawer';

export function PosMenuModals() {
  return (
    <>
      <AddCategoryModal />
      <ItemImageModal />
      <StockDrawer />
    </>
  );
}
