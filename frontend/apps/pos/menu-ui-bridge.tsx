import './menu/window-adapter';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MenuWorkspace } from './menu/components/MenuWorkspace';
import { PosMenuModals } from './menu/components/PosMenuModals';

const viewMenu = document.getElementById('view-menu');
if (viewMenu) {
  const workspaceRoot = createRoot(viewMenu);
  flushSync(() => {
    workspaceRoot.render(<MenuWorkspace />);
  });
}

const menuModalsContainer = document.getElementById('pos-menu-modals-root');
if (menuModalsContainer) {
  const modalsRoot = createRoot(menuModalsContainer);
  flushSync(() => {
    modalsRoot.render(<PosMenuModals />);
  });
}
