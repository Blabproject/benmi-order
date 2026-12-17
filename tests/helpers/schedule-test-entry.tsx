import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import {
  ScheduleWorkspaceContainer,
  initPosScheduleRuntime
} from '../../frontend/apps/pos/schedule/ScheduleWorkspaceContainer';

initPosScheduleRuntime();

const mount = document.getElementById('menu-schedule-workspace-root');
if (mount) {
  flushSync(() => {
    createRoot(mount).render(<ScheduleWorkspaceContainer />);
  });
}
