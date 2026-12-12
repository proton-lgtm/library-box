import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import type { DownloadQueueItem } from "../shared/types";
import { QueueProgress } from "./QueueProgress";

interface SidebarDownloadsProps {
  downloads: DownloadQueueItem[];
  active: boolean;
  onClick: () => void;
}

export function SidebarDownloads({ downloads, active, onClick }: SidebarDownloadsProps) {
  const [selectedId, setSelectedId] = useState<string>();
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const eligible = downloads.filter((item) => item.kind === "game" &&
    (item.status === "downloading" || item.status === "applying"));
  const selected = eligible.find((item) => item.id === selectedId) ?? eligible[0];
  const currentBatch = eligible.length
    ? [...batchIds, ...eligible.map((item) => item.id).filter((id) => !batchIds.includes(id))]
    : [];
  const nextId = selected?.id;
  useEffect(() => {
    setSelectedId(nextId);
    setBatchIds((previous) => {
      const activeIds = downloads.filter((item) => item.kind === "game" &&
        (item.status === "downloading" || item.status === "applying")).map((item) => item.id);
      if (!activeIds.length) return previous.length ? [] : previous;
      const additions = activeIds.filter((id) => !previous.includes(id));
      return additions.length ? [...previous, ...additions] : previous;
    });
  }, [nextId, downloads]);

  const processing = selected && (selected.status === "applying" || selected.phase !== null);
  const status = selected?.phase === "extracting" ? "Extracting"
    : processing ? "Installing" : "Downloading";
  const total = selected && (selected.totalBytes ?? (selected.kind === "game" ? selected.expectedBytes : null));
  const safeTotal = typeof total === "number" && Number.isFinite(total) && total > 0 ? total : null;

  return (
    <button
      className={`nav-item sidebar-downloads${selected ? " has-progress" : ""}`}
      onClick={onClick}
      aria-label="Downloads"
      aria-current={active ? "page" : undefined}
      title={selected ? `${status}: ${selected.gameName}` : "Downloads"}
    >
      {selected ? (
        <>
          <span className="sidebar-download-count">{currentBatch.indexOf(selected.id) + 1}/{currentBatch.length}</span>
          <span className="sidebar-download-content">
            <QueueProgress showPercentage={false} download={{ ...selected, totalBytes: safeTotal,
              ...(selected.kind === "game" ? { expectedBytes: safeTotal } : {}),
              bytesDownloaded: Number.isFinite(selected.bytesDownloaded) ? selected.bytesDownloaded : 0,
            }} label={`${status} ${selected.gameName}`} />
          </span>
        </>
      ) : <><Download size={20} strokeWidth={1.8} /><span>Downloads</span></>}
    </button>
  );
}
