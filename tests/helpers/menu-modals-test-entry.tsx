import '../../frontend/apps/pos/menu/window-adapter';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MenuWorkspace } from '../../frontend/apps/pos/menu/components/MenuWorkspace';
import { PosMenuModals } from '../../frontend/apps/pos/menu/components/PosMenuModals';

const viewMenu = document.getElementById('view-menu');
if (viewMenu) {
  flushSync(() => {
    createRoot(viewMenu).render(<MenuWorkspace />);
  });
}

const menuModalsContainer = document.getElementById('pos-menu-modals-root');
if (menuModalsContainer) {
  flushSync(() => {
    createRoot(menuModalsContainer).render(<PosMenuModals />);
  });
}
