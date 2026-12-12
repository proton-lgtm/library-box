import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe2, X } from "lucide-react";
import { operatingSystems, type DownloadArtifact, type Game, type OperatingSystem } from "../shared/types";
import { bestDownloadLink, bestDownloadProvider, displayLabel, downloadProviders } from "./format";

const DOWNLOAD_PROVIDER_KEY = "game-library.preferred-download-provider";

interface DownloadDialogProps {
  game: Game;
  destination: string;
  starting: boolean;
  selectedVersion?: string;
  isUpdate?: boolean;
  onChooseDestination: () => Promise<void>;
  onStart: (options: { url: string; runAfter: boolean; selectedModIds: number[]; version?: string; operatingSystem?: OperatingSystem; isUpdate?: boolean }) => Promise<void>;
  onClose: () => void;
}

export function DownloadDialog({
  game,
  destination,
  starting,
  selectedVersion,
  isUpdate = false,
  onChooseDestination,
  onStart,
  onClose,
}: DownloadDialogProps) {
  const [runAfter, setRunAfter] = useState(false);
  const [selectedModIds, setSelectedModIds] = useState<number[]>([]);
  const version = isUpdate ? game.versions?.[0] : selectedVersion ?? game.versions?.[0] ?? game.version ?? undefined;
  const details = game.versionDetails?.find((item) => item.version === version);
  const hasVersionDetails = game.versionDetails !== undefined;
  const systems = operatingSystems.filter((os) => details?.downloadLinks[os]?.some((item) => item.download_url));
  const [chosenSystem, setChosenSystem] = useState<OperatingSystem | undefined>(systems[0]);
  const system = chosenSystem && systems.includes(chosenSystem) ? chosenSystem : systems[0];
  const artifacts: DownloadArtifact[] = system ? (details?.downloadLinks[system] ?? []).filter((item) => Boolean(item.download_url)) : [];
  const legacyProviders = hasVersionDetails ? [] : downloadProviders(game);
  const providers = hasVersionDetails
    ? artifacts.map((item) => ({ key: `${item.provider_slug}:${item.download_url}`, slug: item.provider_slug, label: item.provider_name || displayLabel(item.provider_slug), url: item.download_url, fileExt: item.file_ext }))
    : legacyProviders.map(([slug, url]) => ({ key: `${slug}:${url}`, slug, label: displayLabel(slug), url, fileExt: "" }));
  const [chosenProvider, setChosenProvider] = useState("");
  const preferred = localStorage.getItem(DOWNLOAD_PROVIDER_KEY);
  const legacyBest = bestDownloadProvider(game)?.[0];
  const selectedProvider = providers.find((item) => item.key === chosenProvider)
    ?? providers.find((item) => item.slug === preferred)
    ?? providers.find((item) => item.slug === legacyBest)
    ?? providers[0];
  const selectedUrl = selectedProvider?.url;
  const mods = details?.mods ?? game.mods;
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const providerMenu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setChosenSystem(undefined);
    setChosenProvider("");
    setSelectedModIds([]);
    setProviderMenuOpen(false);
  }, [game.id, version]);

  useEffect(() => {
    if (!providerMenuOpen) return;
    const close = (event: MouseEvent) => {
      if (!providerMenu.current?.contains(event.target as Node)) setProviderMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProviderMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [providerMenuOpen]);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="download-title">
        <button className="modal-close" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        <h2 id="download-title">{isUpdate ? "Update" : "Download"} {game.name}</h2>
        <div style={{ display: "flex", gap: 12, alignItems: "start" }}>
          {systems.length > 0 && (
            <label className="dialog-select-field" style={{ flex: 1, minWidth: 0 }}>
              <span>Operating system</span>
              <select className="provider-select-trigger" value={system} disabled={starting} onChange={(event) => {
                setChosenSystem(event.target.value as OperatingSystem);
                setChosenProvider("");
                setProviderMenuOpen(false);
              }}>
                {systems.map((os) => <option key={os} value={os}>{osLabel(os)}</option>)}
              </select>
            </label>
          )}
          {(providers.length > 1 || (hasVersionDetails && providers.length > 0)) && (
          <div className="dialog-select-field" ref={providerMenu} style={{ flex: 1, minWidth: 0 }}>
            <span id="download-provider-label">Download source</span>
            <button
              type="button"
              className="provider-select-trigger"
              aria-labelledby="download-provider-label download-provider-value"
              aria-haspopup="listbox"
              aria-expanded={providerMenuOpen}
              disabled={starting}
              onClick={() => setProviderMenuOpen((open) => !open)}
            >
              {selectedUrl && <ProviderFavicon url={selectedUrl} />}
              <span id="download-provider-value">{selectedProvider?.label}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </button>
            {providerMenuOpen && (
              <div className="provider-select-menu" role="listbox" aria-labelledby="download-provider-label">
                {providers.map((item) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedProvider?.key === item.key}
                    className={selectedProvider?.key === item.key ? "selected" : ""}
                    key={item.key}
                    onClick={() => {
                      setChosenProvider(item.key);
                      localStorage.setItem(DOWNLOAD_PROVIDER_KEY, item.slug);
                      setProviderMenuOpen(false);
                    }}
                  >
                    <ProviderFavicon url={item.url} />
                    <span>{item.label}{item.fileExt ? ` (${item.fileExt})` : ""}</span>
                    {selectedProvider?.key === item.key && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          )}
        </div>
        <label className="field-label" htmlFor="destination-folder">Install folder</label>
        <div className="folder-picker">
          <span id="destination-folder" title={destination}>{destination || "No folder selected"}</span>
          {!isUpdate && <button className="button-secondary" onClick={() => void onChooseDestination()}>Browse</button>}
        </div>
        {isUpdate && <p>The existing installation will be backed up before the update replaces it. Saves and mods are not automatically merged into the updated installation.</p>}
        {!isUpdate && mods.length > 0 && (
          <fieldset className="mod-picker">
            <legend>Mods</legend>
            <div className="mod-options">
              {mods.map((mod, index) => {
                const modUrl = bestDownloadLink({ ...game, downloadLinks: mod.download_links });
                return (
                  <label className="mod-option" key={`${mod.name}-${index}`}>
                    <input
                      type="checkbox"
                      checked={selectedModIds.includes(index)}
                      disabled={!modUrl || starting}
                      onChange={(event) => {
                        setSelectedModIds((current) => event.target.checked
                          ? [...current, index]
                          : current.filter((id) => id !== index));
                      }}
                    />
                    <strong>{mod.name}</strong>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        {!isUpdate && <label className="checkbox-row">
          <input type="checkbox" checked={runAfter} onChange={(event) => setRunAfter(event.target.checked)} />
          <span>Run after install</span>
        </label>}
        <button
          className="button-primary modal-submit"
          disabled={!destination || !selectedUrl || starting}
          onClick={() => { if (selectedUrl) void onStart({ url: selectedUrl, runAfter, selectedModIds, ...(hasVersionDetails && version !== undefined ? { version } : {}), ...(system ? { operatingSystem: system } : {}), ...(isUpdate ? { isUpdate: true } : {}) }); }}
        >
          {starting ? "Starting…" : isUpdate ? "Start update" : "Start download"}
        </button>
      </section>
    </div>
  );
}

function osLabel(os: OperatingSystem): string {
  const names: Record<OperatingSystem, string> = {
    win: "Windows", mac: "macOS", linux: "Linux", "win/linux": "Windows / Linux",
    "win-compressed": "Windows (compressed)", "mac-compressed": "macOS (compressed)",
    "linux-compressed": "Linux (compressed)", "win/linux-compressed": "Windows / Linux (compressed)",
  };
  return names[os];
}

function ProviderFavicon({ url }: { url: string }) {
  let providerOrigin: string;
  try { providerOrigin = new URL(url).origin; } catch { return <Globe2 size={16} aria-hidden="true" />; }
  const faviconUrl = `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(providerOrigin)}&sz=32`;
  return (
    <span className="provider-favicon" aria-hidden="true">
      <Globe2 size={16} />
      <img
        src={faviconUrl}
        alt=""
        onError={(event) => { event.currentTarget.hidden = true; }}
      />
    </span>
  );
}
