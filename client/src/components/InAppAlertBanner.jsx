import React from 'react';
import { X } from 'lucide-react';

export default function InAppAlertBanner({ alerts = [], onOpenMatch, onDismiss }) {
  if (!alerts || alerts.length === 0) return null;

  return (
    <div className="inapp-alerts-stack" aria-label="Live match event notifications">
      {alerts.map((alert) => {
        const isUrgent = alert.kind === 'wicket';
        return (
          <div
            key={alert.id}
            className={`inapp-alert-card kind-${alert.kind}`}
            role={isUrgent ? 'alert' : 'status'}
            aria-live={isUrgent ? 'assertive' : 'polite'}
          >
            <button
              type="button"
              className="inapp-alert-main"
              onClick={() => onOpenMatch?.(alert.matchId)}
              aria-label={`${alert.title} in ${alert.matchLabel}. ${alert.scoreText}. Open match.`}
            >
              <span className={`inapp-alert-badge kind-${alert.kind}`} aria-hidden="true">
                {alert.badge}
              </span>
              <span className="inapp-alert-body">
                <span className="inapp-alert-top">
                  <strong className="inapp-alert-title">{alert.title}</strong>
                  <span className="inapp-alert-match">{alert.matchLabel}</span>
                </span>
                <span className="inapp-alert-score tabular">{alert.scoreText}</span>
                {alert.subtitle && (
                  <span className="inapp-alert-sub">{alert.subtitle}</span>
                )}
              </span>
            </button>
            <button
              type="button"
              className="inapp-alert-close"
              onClick={() => onDismiss?.(alert.id)}
              aria-label="Dismiss notification"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
