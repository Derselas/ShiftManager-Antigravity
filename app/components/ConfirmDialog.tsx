"use client";

export interface DialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  infoOnly?: boolean;
  onConfirm?: () => void;
}

interface ConfirmDialogProps {
  dialog: DialogState;
  onClose: () => void;
}

export function ConfirmDialog({ dialog, onClose }: ConfirmDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="confirm-dialog-title" className="text-base font-bold text-slate-900">
          {dialog.title}
        </h3>
        <p className="mt-2 whitespace-pre-line text-sm text-slate-600">{dialog.message}</p>
        <div className="mt-5 flex justify-end gap-2">
          {!dialog.infoOnly && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Anulează
            </button>
          )}
          <button
            type="button"
            autoFocus
            onClick={() => {
              dialog.onConfirm?.();
              onClose();
            }}
            className={`rounded-lg px-4 py-2 text-xs font-bold text-white ${
              dialog.danger ? "bg-rose-600 hover:bg-rose-700" : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            {dialog.confirmLabel ?? (dialog.infoOnly ? "Am înțeles" : "Confirmă")}
          </button>
        </div>
      </div>
    </div>
  );
}
