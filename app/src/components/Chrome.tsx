// Toasts: the outcome of each call, bottom right.
import { X } from 'lucide-react';
import { dismissToast, useStore } from '../store';

export function Toasts() {
  const s = useStore();
  return (
    <div className="toasts" aria-live="polite">
      {s.toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'fail' || t.kind === 'alarm' ? 'alert' : 'status'}>
          <div>
            <b>{t.title}</b>
            {t.body && <span>{t.body}</span>}
          </div>
          <button aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
