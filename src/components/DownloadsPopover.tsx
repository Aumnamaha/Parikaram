import { invoke } from "@tauri-apps/api/core";
import { CheckCircle2, Download, FolderOpen, Loader2, Trash2, TriangleAlert } from "lucide-react";
import type { DownloadRecord, DownloadStatus } from "../types/store";
import { getHost } from "../lib/url";

interface DownloadsPopoverProps {
  downloads: DownloadRecord[];
  onRefresh: () => void;
  /**
   * Viewport-anchored positioning (position: fixed) computed by the TopBar
   * from the trigger button's bounding rect, so the popover is never clipped
   * above the window or off-screen.
   */
  anchorStyle?: React.CSSProperties;
}

function StatusMark({ status }: { status: DownloadStatus }) {
  if (status === "in_progress") {
    return (
      <Loader2
        size={11}
        className="shrink-0 animate-spin"
        style={{ color: "var(--accent)" }}
        aria-label="Downloading"
      />
    );
  }
  if (status === "failed") {
    return <TriangleAlert size={11} className="shrink-0 text-rose-400" aria-label="Failed" />;
  }
  return <CheckCircle2 size={11} className="shrink-0 text-emerald-500" aria-label="Complete" />;
}

/** Recent download history with native Open / Show in Folder actions. */
export function DownloadsPopover({ downloads, onRefresh, anchorStyle }: DownloadsPopoverProps) {
  const active = downloads.filter((download) => download.status === "in_progress").length;

  const clear = () => {
    invoke("clear_downloads").then(onRefresh).catch(console.error);
  };

  return (
    <div
      role="dialog"
      aria-label="Downloads"
      style={anchorStyle}
      className="glass animate-rise edge-light z-50 w-[340px] overflow-y-auto bg-[var(--glass-strong)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--stroke-soft)] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Download size={13} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <span className="text-[12px] font-medium">Downloads</span>
          {active > 0 && (
            <span
              className="mono rounded-full px-1.5 py-[1px] text-[9px] uppercase tracking-widest"
              style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
            >
              {active} active
            </span>
          )}
        </div>
        <button
          onClick={clear}
          disabled={downloads.length === 0}
          aria-label="Clear finished downloads"
          title="Clear finished downloads"
          className="flex items-center gap-1 text-[10px] text-[var(--text-muted)] transition-colors hover:text-rose-400 disabled:opacity-40"
        >
          <Trash2 size={10} />
          Clear
        </button>
      </div>

      <div className="max-h-72 overflow-y-auto p-1.5">
        {downloads.length === 0 ? (
          <div className="px-3 py-6 text-center">
            <Download size={16} className="mx-auto text-[var(--text-muted)]" aria-hidden="true" />
            <p className="mt-2 text-[11px] text-[var(--text-secondary)]">No downloads yet</p>
            <p className="mt-0.5 text-[10px] leading-relaxed text-[var(--text-muted)]">
              Files you download from a page land here.
            </p>
          </div>
        ) : (
          <ul className="space-y-1">
            {downloads.map((download) => (
              <li key={download.id} className="glass-soft rounded-[10px] px-2 py-1.5">
                <div className="flex items-center gap-1.5">
                  <StatusMark status={download.status} />
                  <span
                    className="min-w-0 flex-1 truncate text-[11.5px] text-[var(--text-primary)]"
                    title={download.fileName}
                  >
                    {download.fileName}
                  </span>
                </div>

                <div className="mt-1 flex items-center gap-1.5">
                  <span className="mono min-w-0 flex-1 truncate text-[9px] text-[var(--text-muted)]">
                    {getHost(download.url) || download.url}
                  </span>

                  {download.status === "completed" && (
                    <button
                      onClick={() =>
                        invoke("open_download", { path: download.destinationPath }).catch(console.error)
                      }
                      className="shrink-0 rounded-full bg-[var(--glass-quiet)] px-2 py-[2px] text-[9.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                    >
                      Open
                    </button>
                  )}

                  {download.status !== "in_progress" && (
                    <button
                      onClick={() =>
                        invoke("reveal_download", { path: download.destinationPath }).catch(console.error)
                      }
                      title={download.destinationPath}
                      className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--glass-quiet)] px-2 py-[2px] text-[9.5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
                    >
                      <FolderOpen size={9} />
                      Show in folder
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
