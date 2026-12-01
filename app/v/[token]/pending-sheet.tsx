"use client";

export type PendingSourcingItem = {
  requestId: string;
  id: string;
  index: number;
  title?: string;
  code?: string;
  category?: string;
  subcategory?: string;
  kind?: string;
  source?: string;
  requestedAt?: string;
  status: "pending" | "approved" | "rejected";
};

export type PendingSourcingSnapshot = {
  updatedAt: string;
  count: number;
  items: PendingSourcingItem[];
};

type Props = {
  token: string;
  open: boolean;
  snapshot: PendingSourcingSnapshot;
  busy: boolean;
  onClose: () => void;
  onDecided: (next: PendingSourcingSnapshot, message: string) => void;
  onError: (message: string) => void;
};

async function decide(
  token: string,
  body: { decision: "approve" | "reject"; requestId: string; decidedBy: string },
): Promise<{ pending: PendingSourcingSnapshot; decision: string; item: { title?: string; code?: string } }> {
  const res = await fetch(`/api/queues/sourcing/decide?token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    pending?: PendingSourcingSnapshot;
    decision?: string;
    item?: { title?: string; code?: string };
  };
  if (!res.ok || !data.pending) throw new Error(data.error || `Decide failed (${res.status})`);
  return data as { pending: PendingSourcingSnapshot; decision: string; item: { title?: string; code?: string } };
}

export default function PendingSheet({ token, open, snapshot, busy, onClose, onDecided, onError }: Props) {
  if (!open) return null;

  const act = async (item: PendingSourcingItem, decision: "approve" | "reject") => {
    try {
      const result = await decide(token, { decision, requestId: item.requestId, decidedBy: "viewer" });
      const label = item.title || item.code || item.id.slice(0, 8);
      onDecided(result.pending, `${decision === "approve" ? "Approved" : "Rejected"} ${label}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Decide failed");
    }
  };

  return (
    <div className="pending-sheet" role="dialog" aria-modal="true" aria-labelledby="pending-sheet-title">
      <div className="pending-sheet-head">
        <h2 id="pending-sheet-title">Pending sourcing</h2>
        <p className="pending-count">{snapshot.count === 0 ? "Nothing waiting" : `${snapshot.count} to review`}</p>
        <button type="button" className="select-action" onClick={onClose}>
          Close
        </button>
      </div>
      {snapshot.items.length === 0 ? (
        <p className="pending-empty">New requests from the viewer or a voice call will appear here live.</p>
      ) : (
        <ul className="pending-list">
          {snapshot.items.map((item) => (
            <li key={item.requestId} className="pending-row">
              <div className="pending-meta">
                <span className="pending-index">{item.index}</span>
                <div>
                  <p className="pending-title">{item.title || item.code || item.id}</p>
                  <p className="pending-sub">
                    {[item.code, item.subcategory || item.category, item.kind, item.source].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </div>
              <div className="pending-actions">
                <button type="button" className="select-action" disabled={busy} onClick={() => act(item, "approve")}>
                  Approve
                </button>
                <button type="button" className="select-action" disabled={busy} onClick={() => act(item, "reject")}>
                  Reject
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
