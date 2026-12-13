import { AddCategoryModal } from './AddCategoryModal';
import { BundleEditorDrawer } from './BundleEditorDrawer';
import { BundleGuideModal } from './BundleGuideModal';
import { BundleWizard } from './BundleWizard';
import { CreationTypeModal } from './CreationTypeModal';
import { ItemImageModal } from './ItemImageModal';
import { StockDrawer } from './StockDrawer';

export function PosMenuModals() {
  return (
    <>
      <AddCategoryModal />
      <ItemImageModal />
      <CreationTypeModal />
      <StockDrawer />
      <BundleEditorDrawer />
      <BundleGuideModal />
      <BundleWizard />
    </>
  );
}
