import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmActionItem {
  label: string;
  detail?: string;
}

interface ConfirmDriveActionModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  affectedItems: ConfirmActionItem[];
  confirmLabel: string;
  cancelLabel?: string;
  isDestructive?: boolean;
  isSubmitting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDriveActionModal({
  isOpen,
  title,
  description,
  affectedItems,
  confirmLabel,
  cancelLabel = 'Cancelar',
  isDestructive = false,
  isSubmitting = false,
  onConfirm,
  onCancel,
}: ConfirmDriveActionModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-drive-title"
    >
      <div className="w-full max-w-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center border ${
                isDestructive
                  ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400'
                  : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-400'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3
                id="confirm-drive-title"
                className="break-words text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {title}
              </h3>
              <p className="mt-1 break-words text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Cerrar diálogo"
            className="flex h-8 w-8 shrink-0 items-center justify-center text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {affectedItems.length > 0 && (
          <div className="mt-4 max-h-48 overflow-y-auto border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              Archivos afectados en Google Drive ({affectedItems.length})
            </p>
            <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
              {affectedItems.map((item, idx) => (
                <li key={`${item.label}-${idx}`} className="flex min-w-0 items-baseline justify-between gap-3">
                  <span className="min-w-0 flex-1 truncate font-mono-tabular font-medium">{item.label}</span>
                  {item.detail && (
                    <span className="shrink-0 text-slate-500 dark:text-slate-400">
                      {item.detail}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="h-10 border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className={`h-10 px-4 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
              isDestructive
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            {isSubmitting ? 'Procesando en Drive...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
