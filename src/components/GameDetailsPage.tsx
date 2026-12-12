import { ArrowDownToLine, ArrowLeft, CalendarDays, ExternalLink, Globe2, Layers3, Play, Puzzle, RefreshCw, ShieldCheck } from "lucide-react";
import type { Game } from "../shared/types";
import { Cover } from "./Cover";
import { ReloadButton, type ReloadProps } from "./ReloadButton";
import { bestDownloadLink, displayLabel, formatBytes, formatDate } from "./format";

interface GameDetailsPageProps extends ReloadProps {
  game: Game;
  installed: boolean;
  downloading: boolean;
  onBack: () => void;
  onDownload: () => void;
  selectedVersion?: string;
  onSelectVersion?: (version: string) => void;
  installedVersion?: string | null;
  onUpdate?: () => void;
  onViewDownloads: () => void;
  onLaunch: () => void;
  onApplyMods: () => void;
  onOpenExternal: (url: string) => void;
}

export function GameDetailsPage({
  game,
  installed,
  downloading,
  onBack,
  onDownload,
  selectedVersion,
  onSelectVersion,
  installedVersion,
  onUpdate,
  onViewDownloads,
  onLaunch,
  onApplyMods,
  onOpenExternal,
  onReload,
  reloading,
}: GameDetailsPageProps) {
  const version = selectedVersion ?? game.versions?.[0] ?? game.version ?? undefined;
  const versionDetails = game.versionDetails?.find((item) => item.version === version);
  const artifacts = versionDetails ? Object.values(versionDetails.downloadLinks).flat() : [];
  const mainArtifact = artifacts.find((item) => item.download_url);
  const mainDownload = game.versionDetails !== undefined ? mainArtifact?.download_url : bestDownloadLink(game);
  const latestVersion = game.versions?.[0];
  const latestDetails = game.versionDetails?.find((item) => item.version === latestVersion);
  const latestHasDownload = latestDetails && Object.values(latestDetails.downloadLinks).some((items) => items?.some((item) => item.download_url));
  const canUpdate = installed && onUpdate && latestVersion !== undefined && latestVersion !== installedVersion && latestHasDownload;
  const mods = versionDetails?.mods ?? game.mods;
  const description = versionDetails?.description ?? game.description;
  const sizeBytes = mainArtifact?.size_bytes ?? game.sizeBytes;

  return (
    <section className="detail-page">
      <div className="detail-navigation-row">
        <button className="back-link" onClick={onBack}><ArrowLeft size={18} /> Back</button>
        <ReloadButton onReload={onReload} reloading={reloading} />
      </div>
      <div className="detail-layout">
        <div className="detail-art"><Cover game={game} /></div>
        <div className="detail-info">
          <h1>{game.name}</h1>
          {description && <p className="detail-description">{description}</p>}
          <div className="game-meta">
            {game.versions && game.versions.length > 0 && onSelectVersion ? (
              <span><Layers3 size={16} /><label>Version <select aria-label="Version" value={version ?? ""} onChange={(event) => onSelectVersion(event.target.value)} style={{ background: "#1c1835", color: "inherit", border: 0 }}>
                {game.versions.map((item) => <option key={item} value={item}>{item || "Unknown"}</option>)}
              </select></label></span>
            ) : version !== undefined && <span><Layers3 size={16} /> Version {version || "Unknown"}</span>}
            {game.operatingSystems?.map((operatingSystem) => <span key={operatingSystem}><Globe2 size={16} /> {operatingSystem}</span>)}
            {game.releaseDate && <span><CalendarDays size={16} /> Release date: {formatDate(game.releaseDate)}</span>}
            {game.lastUpdated && <span><RefreshCw size={16} /> Last updated: {formatDate(game.lastUpdated)}</span>}
            {game.sizeBytes != null && <span><Layers3 size={16} /> {formatBytes(game.sizeBytes)}</span>}
          </div>
          {game.tags && game.tags.length > 0 && (
            <div className="game-tags">{game.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
          )}

          <div className="detail-panels">
            <section className="detail-panel download-panel">
              <h2><ArrowDownToLine size={21} /> Download</h2>
              <div className="download-panel-body">
                <div className="provider-detail">
                  <span className="panel-icon"><Layers3 size={25} /></span>
                  <span><small>Host</small><strong>{mainDownload ? mainArtifact?.provider_name || displayLabel(Object.keys(game.downloadLinks).find((key) => game.downloadLinks[key] === mainDownload) ?? "Download") : "Unavailable"}</strong></span>
                </div>
                <div className="provider-detail">
                  <span className="panel-icon"><Layers3 size={25} /></span>
                  <span><small>File size</small><strong>{sizeBytes == null ? "—" : formatBytes(sizeBytes)}</strong></span>
                </div>
                <button
                  className="button-primary"
                  disabled={!installed && !downloading && !mainDownload}
                  onClick={installed ? onLaunch : downloading ? onViewDownloads : onDownload}
                >
                  {installed ? <Play size={18} /> : <ArrowDownToLine size={18} />}
                  {installed ? "Play" : downloading ? "Downloading" : "Download"}
                </button>
                {canUpdate && <button className="button-secondary" disabled={downloading} onClick={onUpdate}><RefreshCw size={18} /> Update to {latestVersion || "Unknown"}</button>}
              </div>
              <p className="safe-note"><ShieldCheck size={16} /> Secure &amp; safe download · External link</p>
            </section>

            {mods.length > 0 && (
              <section className="detail-panel mods-panel">
                <h2><Puzzle size={21} /> Mods &amp; extras</h2>
                <div className="mods-list">
                  {mods.map((mod, index) => {
                    return (
                      <article className="mod-card" key={`${mod.name}-${index}`}>
                        <span className="mod-icon"><Puzzle size={27} /></span>
                        <span className="mod-description"><strong>{mod.name}</strong><small>Optional content for {game.name}.</small></span>
                      </article>
                    );
                  })}
                </div>
                {installed && (
                  <button className="button-outline apply-mods-button" onClick={onApplyMods}>
                    <Puzzle size={16} /> Apply mods
                  </button>
                )}
              </section>
            )}

            {game.developerLinks && Object.keys(game.developerLinks).length > 0 && (
              <section className="detail-panel developer-panel">
                <h2><ExternalLink size={20} /> Developer links</h2>
                <div className="developer-links">
                  {Object.entries(game.developerLinks).map(([label, url]) => (
                    <button key={label} onClick={() => onOpenExternal(url)}>
                      <Globe2 size={16} /> {displayLabel(label)} <ExternalLink size={14} />
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
          {game.detailsLastUpdated && <span className="details-updated">Details updated {formatDate(game.detailsLastUpdated)}</span>}
        </div>
      </div>
    </section>
  );
}
