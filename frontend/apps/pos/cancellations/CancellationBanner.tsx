import { AlertTriangleIcon } from '@shared/ui/PosIcons';
import { Button } from '@shared/ui/button';
import { translatePos } from '@shared/i18n/pos-dictionary';
import { usePosSessionStore } from '../stores/pos-session-store';
import {
  getPendingCancellations,
  openCancellationRequests,
  useCancellationSnapshot,
} from './cancellations-store';

export function CancellationBanner() {
  const snapshot = useCancellationSnapshot();
  const locale = usePosSessionStore((s) => s.locale);
  const tr = (key: Parameters<typeof translatePos>[1], params?: Record<string, string | number>) =>
    translatePos(locale, key, params);

  const pendingCount = getPendingCancellations(snapshot.requests).length;
  const failedCount = snapshot.requests.filter((r) => r.notification_status === 'failed').length;
  const alertCount = snapshot.technicalAlerts.length;
  const visible = Boolean(pendingCount || failedCount || alertCount || snapshot.offline);

  const labelText = snapshot.offline
    ? tr('cancelOffline')
    : [
        pendingCount ? tr('cancelCount', { count: pendingCount }) : '',
        failedCount ? tr('cancelFailedCount', { count: failedCount }) : '',
        alertCount ? tr('cancelTechnicalCount', { count: alertCount }) : '',
      ]
        .filter(Boolean)
        .join(' · ');

  return (
    <div id="cancellation-banner" className="cancel-banner" role="region" aria-live="polite" hidden={!visible}>
      <span id="cancellation-banner-label" className="cancel-banner-label">
        <AlertTriangleIcon size={18} />
        <span>{labelText}</span>
      </span>
      <Button
        type="button"
        className="btn"
        id="cancellation-banner-open"
        disabled={!snapshot.requests.length && !alertCount}
        onClick={() => openCancellationRequests(null)}
      >
        {tr('cancelOpen')}
      </Button>
    </div>
  );
}
