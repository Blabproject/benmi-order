import { BatchTableModal } from './BatchTableModal';
import { PrinterGuideModal } from './PrinterGuideModal';
import { TableEditorModal } from './TableEditorModal';
import { TableQrModal } from './TableQrModal';

export function PosSettingsModals() {
  return (
    <>
      <TableEditorModal />
      <TableQrModal />
      <BatchTableModal />
      <PrinterGuideModal />
    </>
  );
}
