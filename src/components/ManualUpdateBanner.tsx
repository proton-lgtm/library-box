import { ArrowUpRight, X } from "lucide-react";

interface ManualUpdateBannerProps {
  version: string;
  onOpen: () => void;
  onDismiss: () => void;
}

export function ManualUpdateBanner({ version, onOpen, onDismiss }: ManualUpdateBannerProps) {
  return (
    <section className="manual-update-banner" aria-label="App update available" role="status">
      <span><strong>Playmart {version} is available.</strong> Download the latest release to update this build.</span>
      <button className="button-secondary" onClick={onOpen}>View release <ArrowUpRight size={16} /></button>
      <button className="update-banner-close" aria-label="Dismiss update notification" onClick={onDismiss}><X size={18} /></button>
    </section>
  );
}
