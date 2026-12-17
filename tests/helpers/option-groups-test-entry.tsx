import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import {
  PosOptionGroupsDrawerSlot,
  PosOptionGroupsSidebarSlot,
  PosOptionGroupsWorkspaceSlot,
  initOptionGroupsRuntime
} from '../../frontend/apps/pos/PosOptionGroupsRuntime';

// Test-only harness that mounts the production OptionGroups slots into bare JSDOM/Playwright fixtures.
initOptionGroupsRuntime();

let drawerRoot: Root | null = null;
let sidebarRoot: Root | null = null;
let sidebarHostEl: HTMLElement | null = null;
let workspaceRoot: Root | null = null;
let workspaceHostEl: HTMLElement | null = null;

function ensureDrawer(): void {
  let host = document.getElementById('pos-option-groups-drawer-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'pos-option-groups-drawer-host';
    document.body.appendChild(host);
  }
  if (!drawerRoot) {
    drawerRoot = createRoot(host);
    flushSync(() => {
      drawerRoot?.render(<PosOptionGroupsDrawerSlot />);
    });
  }
}

ensureDrawer();

const win = window as unknown as {
  UnifiedMenu?: {
    sidebar: () => boolean;
    workspace: () => boolean;
    product: (...args: unknown[]) => Promise<void>;
    group: (...args: unknown[]) => Promise<void>;
    option: (...args: unknown[]) => Promise<void>;
  };
};

if (win.UnifiedMenu) {
  const origSidebar = win.UnifiedMenu.sidebar;
  const origWorkspace = win.UnifiedMenu.workspace;
  const origProduct = win.UnifiedMenu.product;
  const origGroup = win.UnifiedMenu.group;
  const origOption = win.UnifiedMenu.option;

  win.UnifiedMenu.product = (...args) => {
    ensureDrawer();
    return origProduct(...args);
  };
  win.UnifiedMenu.group = (...args) => {
    ensureDrawer();
    return origGroup(...args);
  };
  win.UnifiedMenu.option = (...args) => {
    ensureDrawer();
    return origOption(...args);
  };

  win.UnifiedMenu.workspace = () => {
    const ok = origWorkspace();
    if (!ok) return false;
    const container = document.getElementById('menu-editor-body');
    if (container && (!workspaceHostEl || !container.contains(workspaceHostEl))) {
      workspaceRoot?.unmount();
      container.innerHTML = '';
      workspaceHostEl = document.createElement('div');
      container.appendChild(workspaceHostEl);
      workspaceRoot = createRoot(workspaceHostEl);
      flushSync(() => {
        workspaceRoot?.render(<PosOptionGroupsWorkspaceSlot />);
      });
    }
    return true;
  };

  win.UnifiedMenu.sidebar = () => {
    const ok = origSidebar();
    if (!ok) return false;
    const container = document.getElementById('menu-categories');
    if (container && (!sidebarHostEl || !container.contains(sidebarHostEl))) {
      sidebarRoot?.unmount();
      container.innerHTML = '';
      sidebarHostEl = document.createElement('div');
      container.appendChild(sidebarHostEl);
      sidebarRoot = createRoot(sidebarHostEl);
      flushSync(() => {
        sidebarRoot?.render(<PosOptionGroupsSidebarSlot />);
      });
    }
    win.UnifiedMenu?.workspace();
    return true;
  };
}
