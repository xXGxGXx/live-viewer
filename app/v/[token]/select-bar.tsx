"use client";

type Props = {
  count: number;
  busy: boolean;
  canShare: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onDone: () => void;
  onDownload: () => void;
  onShare: () => void;
  onSourcing: () => void;
  onCanva: () => void;
  onFavourite: () => void;
};

export default function SelectBar({
  count,
  busy,
  canShare,
  onSelectAll,
  onClear,
  onDone,
  onDownload,
  onShare,
  onSourcing,
  onCanva,
  onFavourite,
}: Props) {
  return (
    <div className="select-bar" role="toolbar" aria-label="Bulk selection actions">
      <div className="select-bar-row">
        <span className="select-count">{count} selected</span>
        <button type="button" className="select-action" disabled={busy} onClick={onSelectAll}>
          Select all
        </button>
        <button type="button" className="select-action" disabled={busy || count === 0} onClick={onClear}>
          Clear
        </button>
        <button type="button" className="select-action" disabled={busy} onClick={onDone}>
          Done
        </button>
      </div>
      <div className="select-bar-row">
        <button type="button" className="select-action" disabled={busy || count === 0} onClick={onDownload}>
          Download
        </button>
        {canShare ? (
          <button type="button" className="select-action" disabled={busy || count === 0} onClick={onShare}>
            Share/Save
          </button>
        ) : null}
        <button type="button" className="select-action" disabled={busy || count === 0} onClick={onSourcing}>
          Send to sourcing
        </button>
        <button type="button" className="select-action" disabled={busy || count === 0} onClick={onCanva}>
          Queue for Canva
        </button>
        <button type="button" className="select-action" disabled={busy || count === 0} onClick={onFavourite}>
          Favourite
        </button>
      </div>
    </div>
  );
}
