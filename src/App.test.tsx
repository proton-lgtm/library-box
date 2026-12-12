// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthState, DesktopApi, DownloadQueueItem, Game, GameDownloadQueueItem, InstalledGame } from "./shared/types";
import { DownloadsPage } from "./components/DownloadsPage";
import App from "./App";

const game: Game = {
  id: 1,
  name: "Sample Game",
  thumbnail: "",
  downloadLinks: { direct_link: "https://downloads.example/game.zip" },
  mods: [],
  installDir: null,
};

function gameQueueItem(overrides: Partial<GameDownloadQueueItem> = {}): GameDownloadQueueItem {
  return {
    id: "game:1",
    kind: "game",
    gameId: 1,
    gameName: "Sample Game",
    thumbnail: "",
    status: "downloading",
    bytesDownloaded: 50,
    totalBytes: 100,
    expectedBytes: 100,
    error: null,
    phase: null,
    detail: null,
    phaseDetail: null,
    installDir: "C:\\Games\\Sample Game",
    ...overrides,
  };
}

let api: DesktopApi;
let installed: InstalledGame[];
let authState: AuthState;

beforeEach(() => {
  localStorage.clear();
  installed = [];
  authState = { status: "anonymous", email: null, message: null };
  api = {
    getAppVersion: vi.fn().mockResolvedValue("0.1.0"),
    listGames: vi.fn().mockResolvedValue([game]),
    refreshCatalog: vi.fn().mockResolvedValue({
      games: [game],
      stale: false,
      lastSyncedAt: "2026-11-05T00:00:00.000Z",
      error: null,
    }),
    getAuthState: vi.fn().mockImplementation(async () => authState),
    signIn: vi.fn().mockImplementation(async ({ email }) => {
      authState = { status: "account", email, message: null };
      return authState;
    }),
    upgradeAnonymousAccount: vi.fn().mockImplementation(async ({ email }) => {
      authState = { status: "account", email, message: null };
      return authState;
    }),
    signOut: vi.fn().mockImplementation(async () => {
      authState = { status: "anonymous", email: null, message: null };
      return authState;
    }),
    openExternal: vi.fn().mockResolvedValue(undefined),
    getManualUpdate: vi.fn().mockResolvedValue(null),
    dismissManualUpdate: vi.fn().mockResolvedValue(undefined),
    onManualUpdate: vi.fn().mockReturnValue(vi.fn()),
    listDownloads: vi.fn().mockResolvedValue([]),
    listLibrary: vi.fn().mockImplementation(async () => installed),
    chooseDestination: vi.fn().mockResolvedValue("C:\\Games"),
    startDownload: vi.fn().mockResolvedValue(undefined),
    pauseDownload: vi.fn().mockResolvedValue(undefined),
    resumeDownload: vi.fn().mockResolvedValue(undefined),
    manualDownload: vi.fn().mockResolvedValue(undefined),
    cancelDownload: vi.fn().mockResolvedValue(undefined),
    dismissTerminalDownload: vi.fn().mockResolvedValue(undefined),
    clearTerminalDownloads: vi.fn().mockResolvedValue(undefined),
    cancelModDownload: vi.fn().mockResolvedValue(undefined),
    retryModDownload: vi.fn().mockResolvedValue(undefined),
    applyMods: vi.fn().mockResolvedValue(undefined),
    removeAllMods: vi.fn().mockResolvedValue(undefined),
    reverifyLocalGames: vi.fn().mockResolvedValue(undefined),
    launchGame: vi.fn().mockResolvedValue(undefined),
    stopGame: vi.fn().mockResolvedValue(undefined),
    deleteGame: vi.fn().mockResolvedValue(undefined),
    minimizeWindow: vi.fn().mockResolvedValue(undefined),
    toggleMaximizeWindow: vi.fn().mockResolvedValue(false),
    isWindowMaximized: vi.fn().mockResolvedValue(false),
    closeWindow: vi.fn().mockResolvedValue(undefined),
    onDownloadUpdate: vi.fn().mockReturnValue(vi.fn()),
    onWindowMaximized: vi.fn().mockReturnValue(vi.fn()),
  };
  Object.defineProperty(window, "library", { value: api, configurable: true });
});

afterEach(cleanup);

describe("Electron game library UI", () => {
  it("shows manual updates only on Home and dismisses them through the main process", async () => {
    const update = { version: "v9.0.0", url: "https://github.com/proton-lgtm/library-box/releases" };
    api.getManualUpdate = vi.fn().mockResolvedValue(update);
    api.dismissManualUpdate = vi.fn().mockImplementation(async () => {
      api.getManualUpdate = vi.fn().mockResolvedValue(null);
    });
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    expect(await screen.findByText("Playmart v9.0.0 is available.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Library" }));
    expect(screen.queryByText("Playmart v9.0.0 is available.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Home" }));
    await user.click(screen.getByRole("button", { name: "View release" }));
    expect(api.openExternal).toHaveBeenCalledWith(update.url);
    await user.click(screen.getByRole("button", { name: "Dismiss update notification" }));
    await waitFor(() => expect(screen.queryByText("Playmart v9.0.0 is available.")).toBeNull());
    expect(api.dismissManualUpdate).toHaveBeenCalledOnce();
    unmount();
    render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    expect(screen.queryByText("Playmart v9.0.0 is available.")).toBeNull();
  });

  it("does not overwrite a live update event with an older startup snapshot", async () => {
    let resolveSnapshot!: (value: null) => void;
    api.getManualUpdate = vi.fn().mockImplementation(() => new Promise<null>((resolve) => { resolveSnapshot = resolve; }));
    api.onManualUpdate = vi.fn().mockImplementation((callback) => {
      callback({ version: "v9.0.0", url: "https://github.com/proton-lgtm/library-box/releases" });
      return vi.fn();
    });
    render(<App />);
    expect(await screen.findByText("Playmart v9.0.0 is available.")).toBeTruthy();
    resolveSnapshot(null);
    await waitFor(() => expect(screen.getByText("Playmart v9.0.0 is available.")).toBeTruthy());
  });

  it("shows the running app version only at the end of Home", async () => {
    api.getAppVersion = vi.fn().mockResolvedValue("1.2.3");
    const user = userEvent.setup();
    const { container } = render(<App />);
    const version = await screen.findByLabelText("App version");
    expect(version.textContent).toBe("v1.2.3");
    expect(version.parentElement?.lastElementChild).toBe(version);
    expect(container.querySelector(".page-scroll-area")?.contains(version)).toBe(true);
    expect(container.querySelector(".page-scroll-area .topbar")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Library" }));
    expect(screen.queryByLabelText("App version")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Home" }));
    expect(await screen.findByLabelText("App version")).toBeTruthy();
    await user.click(container.querySelector(".game-card") as HTMLButtonElement);
    expect(screen.queryByLabelText("App version")).toBeNull();
  });

  it("shows imported games and opens their detail page", async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    await user.click(container.querySelector(".game-card") as HTMLButtonElement);
    expect(await screen.findByRole("heading", { name: "Sample Game" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });

  it("updates an installed game to the latest version in its existing folder", async () => {
    const artifact = { file_ext: "zip", provider_slug: "host", provider_name: "Host", download_url: "https://downloads.example/new.zip" };
    const versioned: Game = {
      ...game, versions: ["2.0", "1.0"],
      versionDetails: [
        { version: "2.0", description: "Latest", detailsLastUpdated: null, downloadLinks: { win: [artifact] }, mods: [] },
        { version: "1.0", description: "Previous", detailsLastUpdated: null, downloadLinks: {}, mods: [] },
      ],
    };
    installed = [{ ...versioned, installDir: "C:\\Games\\Sample Game", gameRoot: "C:\\Games\\Sample Game", appliedModIds: [], running: false, installedVersion: "1.0" }];
    api.listGames = vi.fn().mockResolvedValue([versioned]);
    api.refreshCatalog = vi.fn().mockResolvedValue({ games: [versioned], stale: false, lastSyncedAt: null, error: null });
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    await user.click(container.querySelector(".game-card") as HTMLButtonElement);
    await user.selectOptions(await screen.findByLabelText("Version"), "1.0");
    await user.click(screen.getByRole("button", { name: "Update to 2.0" }));
    await user.click(screen.getByRole("button", { name: "Start update" }));
    await waitFor(() => expect(api.startDownload).toHaveBeenCalledWith(expect.objectContaining({
      gameId: 1, destination: "C:\\Games\\Sample Game", version: "2.0", operatingSystem: "win",
      isUpdate: true, url: artifact.download_url,
    })));
  });

  it("upgrades the anonymous account using the entered email and password", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Profile" }));
    await user.type(screen.getByLabelText("Email"), "player@example.com");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.type(screen.getByLabelText("Confirm password"), "password123");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => {
      expect(api.upgradeAnonymousAccount).toHaveBeenCalledWith({
        email: "player@example.com",
        password: "password123",
      });
    });
    expect(await screen.findByText("player@example.com")).toBeTruthy();
  });

  it("shows cached catalog state and lets the user retry a refresh", async () => {
    api.refreshCatalog = vi.fn()
      .mockResolvedValueOnce({
        games: [game],
        stale: true,
        lastSyncedAt: "2026-11-04T00:00:00.000Z",
        error: "Network unavailable.",
      })
      .mockResolvedValueOnce({
        games: [game],
        stale: false,
        lastSyncedAt: "2026-11-05T00:00:00.000Z",
        error: null,
      });
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(/Network unavailable/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Refresh catalog" }));
    await waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("asks for an install folder and passes the auto-run preference", async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    await user.click(container.querySelector(".game-card") as HTMLButtonElement);
    await user.click(await screen.findByRole("button", { name: "Download" }));
    await user.click(screen.getByRole("button", { name: "Browse" }));
    expect(await screen.findByText("C:\\Games")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "Run after install" }));
    await user.click(screen.getByRole("button", { name: "Start download" }));
    await waitFor(() => {
      expect(api.startDownload).toHaveBeenCalledWith({
        gameId: 1,
        url: "https://downloads.example/game.zip",
        destination: "C:\\Games",
        runAfter: true,
        selectedModIds: [],
      });
    });
    expect(localStorage.getItem("game-library.install-folder")).toBe("C:\\Games");
  });

  it("remembers and uses a preferred download provider when available", async () => {
    const gameWithProviders: Game = {
      ...game,
      downloadLinks: {
        pixeldrain: "https://pixeldrain.com/u/example",
        gofile: "https://gofile.io/d/example",
      },
    };
    localStorage.setItem("game-library.preferred-download-provider", "gofile");
    api.listGames = vi.fn().mockResolvedValue([gameWithProviders]);
    api.refreshCatalog = vi.fn().mockResolvedValue({
      games: [gameWithProviders],
      stale: false,
      lastSyncedAt: null,
      error: null,
    });
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    await user.click(container.querySelector(".game-card") as HTMLButtonElement);
    await user.click(await screen.findByRole("button", { name: "Download" }));
    const provider = screen.getByRole("button", { name: "Download source Gofile" });
    expect(provider.querySelector("img")?.getAttribute("src")).toContain("google.com/s2/favicons");
    await user.click(provider);
    await user.click(screen.getByRole("option", { name: "Pixeldrain" }));
    await user.click(screen.getByRole("button", { name: "Browse" }));
    await user.click(screen.getByRole("button", { name: "Start download" }));
    await waitFor(() => expect(api.startDownload).toHaveBeenCalledWith(expect.objectContaining({
      url: "https://pixeldrain.com/u/example",
    })));
    expect(localStorage.getItem("game-library.preferred-download-provider")).toBe("pixeldrain");
  });

  it("allows choosing optional mods for installation", async () => {
    const gameWithMods: Game = {
      ...game,
      mods: [
        {
          name: "Gallery Unlocker",
          download_links: { direct_link: "https://downloads.example/gallery.zip" },
          steps_to_apply: [{ type: "move", source_folder: "game", target_folder: "%GAME_ROOT%/game" }],
        },
        {
          name: "Optional Patch",
          download_links: { gofile: "https://gofile.io/d/example" },
          steps_to_apply: [],
        },
      ],
    };
    api.listGames = vi.fn().mockResolvedValue([gameWithMods]);
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    await user.click(container.querySelector(".game-card") as HTMLButtonElement);
    await user.click(await screen.findByRole("button", { name: "Download" }));
    await user.click(screen.getByRole("button", { name: "Browse" }));
    await screen.findByRole("checkbox", { name: /Gallery Unlocker/ });
    await user.click(screen.getByRole("checkbox", { name: /Gallery Unlocker/ }));
    await user.click(screen.getByRole("button", { name: "Start download" }));
    await waitFor(() => {
      expect(api.startDownload).toHaveBeenCalledWith(expect.objectContaining({
        gameId: 1,
        selectedModIds: [0],
      }));
    });
  });

  it("exposes active downloads from navigation and allows pause", async () => {
    const user = userEvent.setup();
    const active = gameQueueItem();
    api.listDownloads = vi.fn().mockResolvedValue([active]);
    const { container } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Downloads" }));
    await user.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(api.pauseDownload).toHaveBeenCalledWith(1));
    expect(container.querySelector(".progress-track")).toBeTruthy();
  });

  it("redirects an in-progress game from details to Downloads", async () => {
    api.listDownloads = vi.fn().mockResolvedValue([gameQueueItem()]);
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    await user.click(container.querySelector(".game-card") as HTMLButtonElement);
    await user.click(await screen.findByRole("button", { name: "Downloading" }));
    expect(await screen.findByRole("heading", { name: "Downloads" })).toBeTruthy();
  });

  it("allows cancelling a failed download", async () => {
    api.listDownloads = vi.fn()
      .mockResolvedValueOnce([gameQueueItem({
        status: "failed",
        error: "Connection interrupted.",
      })])
      .mockResolvedValue([]);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Downloads" }));
    await user.click(screen.getByRole("button", { name: "Cancel Sample Game" }));
    await waitFor(() => expect(api.cancelDownload).toHaveBeenCalledWith(1));
    expect(await screen.findByText("No downloads in this session")).toBeTruthy();
  });

  it("launches and stops installed games from the library", async () => {
    installed = [{
      ...game,
      installDir: "C:\\Games\\Sample Game",
      gameRoot: "C:\\Games\\Sample Game",
      appliedModIds: [],
      running: false,
    }];
    const user = userEvent.setup();
    const { rerender } = render(<App />);
    await user.click(await screen.findByRole("button", { name: "Library" }));
    await user.click(await screen.findByRole("button", { name: "Play Sample Game" }));
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(1));
    installed[0].running = true;
    rerender(<App key="updated-library" />);
    await user.click(await screen.findByRole("button", { name: "Library" }));
    await user.click(await screen.findByRole("button", { name: "Stop Sample Game" }));
    await waitFor(() => expect(api.stopGame).toHaveBeenCalledWith(1));
  });

  it("opens an installed game's store details from the library menu", async () => {
    installed = [{
      ...game,
      installDir: "C:\\Games\\Sample Game",
      gameRoot: "C:\\Games\\Sample Game",
      appliedModIds: [],
      running: false,
    }];
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Library" }));
    await user.click(await screen.findByLabelText("More options for Sample Game"));
    await user.click(screen.getByRole("menuitem", { name: "Details" }));
    expect(await screen.findByRole("heading", { name: "Sample Game" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("confirms and deletes an installed game from the library", async () => {
    installed = [{
      ...game,
      installDir: "C:\\Games\\Sample Game",
      gameRoot: "C:\\Games\\Sample Game",
      appliedModIds: [],
      running: false,
    }];
    api.deleteGame = vi.fn().mockImplementation(async () => { installed = []; });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Library" }));
    await user.click(await screen.findByLabelText("More options for Sample Game"));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const deleteButtons = screen.getAllByRole("button", { name: /^Delete$/ });
    await user.click(deleteButtons[deleteButtons.length - 1]);
    await waitFor(() => expect(api.deleteGame).toHaveBeenCalledWith(1));
    await user.click(screen.getByRole("tab", { name: "Installed" }));
    expect(await screen.findByText("No installed games")).toBeTruthy();
  });

  it("opens installed mod choices and only submits newly selected mods", async () => {
    const gameWithMods: Game = {
      ...game,
      mods: [
        {
          name: "Applied Patch",
          download_links: { direct_link: "https://downloads.example/applied.zip" },
          steps_to_apply: [],
        },
        {
          name: "Optional Patch",
          download_links: { direct_link: "https://downloads.example/optional.zip" },
          steps_to_apply: [],
        },
      ],
    };
    installed = [{
      ...gameWithMods,
      installDir: "C:\\Games\\Sample Game",
      gameRoot: "C:\\Games\\Sample Game",
      appliedModIds: [0],
      running: false,
    }];
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Library" }));
    await user.click(await screen.findByLabelText("More options for Sample Game"));
    await user.click(screen.getByRole("menuitem", { name: "Mods" }));
    const appliedCheckbox = screen.getByRole("checkbox", { name: /Applied Patch/ });
    expect((appliedCheckbox as HTMLInputElement).checked).toBe(true);
    expect((appliedCheckbox as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Apply mods" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("checkbox", { name: /Optional Patch/ }));
    await user.click(screen.getByRole("button", { name: "Apply mods" }));
    await waitFor(() => expect(api.applyMods).toHaveBeenCalledWith(1, [1]));
    expect(await screen.findByRole("heading", { name: "Downloads" })).toBeTruthy();
  });

  it("shows only the Installed and Favorites library tabs", async () => {
    const user = userEvent.setup();
    installed = [{
      ...game,
      installDir: "C:\\Games\\Sample Game",
      gameRoot: "C:\\Games\\Sample Game",
      appliedModIds: [],
      running: false,
    }];
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Library" }));
    expect((await screen.findByRole("tab", { name: "Installed" })).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Sample Game")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "All Games" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Not Installed" })).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Favorites" }));
    expect(await screen.findByText("No favorite games")).toBeTruthy();
  });

  it("keeps completed games in the session queue with a Library action", async () => {
    const onGoToLibrary = vi.fn();
    const completed: DownloadQueueItem = {
      id: "game:1",
      kind: "game",
      gameId: 1,
      gameName: "Sample Game",
      thumbnail: "",
      status: "completed",
      bytesDownloaded: 100,
      totalBytes: 100,
      expectedBytes: 100,
      error: null,
      installDir: "C:\\Games\\Sample Game",
      phase: null,
      detail: null,
      phaseDetail: null,
    };
    const user = userEvent.setup();
    render(<DownloadsPage downloads={[completed]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} onGoToLibrary={onGoToLibrary} />);
    expect(screen.getByText("Downloaded")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Go to Library" }));
    expect(onGoToLibrary).toHaveBeenCalledOnce();
  });

  it("clears or removes only downloaded and cancelled game rows", async () => {
    const onDismiss = vi.fn();
    const onClearFinished = vi.fn();
    const completed = gameQueueItem({ status: "completed" });
    const cancelled = gameQueueItem({
      id: "game:2",
      gameId: 2,
      gameName: "Cancelled Game",
      status: "cancelled",
    });
    const user = userEvent.setup();
    render(
      <DownloadsPage
        downloads={[completed, cancelled]}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onCancel={vi.fn()}
        onDismiss={onDismiss}
        onClearFinished={onClearFinished}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Remove Sample Game from downloads" }));
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onDismiss).toHaveBeenCalledWith(1);
    expect(onClearFinished).toHaveBeenCalledOnce();
  });

  it("shows waiting and failed mods as nested actionable rows without another cover", async () => {
    const onCancelMod = vi.fn();
    const onRetryMod = vi.fn();
    const failed: DownloadQueueItem = {
      id: "mod:1:0",
      kind: "mod",
      gameId: 1,
      gameName: "Sample Game",
      thumbnail: "",
      modId: 0,
      modName: "Community Patch",
      status: "failed",
      bytesDownloaded: 10,
      totalBytes: 100,
      error: "Connection interrupted.",
      installDir: "C:\\Games\\Sample Game",
      phase: "downloading-mod",
      detail: "Community Patch",
      phaseDetail: "Community Patch",
    };
    const user = userEvent.setup();
    const { container, rerender } = render(<DownloadsPage downloads={[failed]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} onCancelMod={onCancelMod} onRetryMod={onRetryMod} />);
    expect(screen.getByRole("button", { name: "Collapse mods for Sample Game" })).toBeTruthy();
    expect(container.querySelector(".mod-queue-row .download-cover")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Try Manually" }));
    await user.click(screen.getByRole("button", { name: "Cancel Community Patch" }));
    expect(onRetryMod).toHaveBeenCalledWith("mod:1:0");
    expect(onCancelMod).toHaveBeenCalledWith("mod:1:0");

    rerender(<DownloadsPage downloads={[{ ...failed, status: "completed", error: null }]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Collapse mods for Sample Game" })).toBeTruthy());
    expect(screen.getByText("Community Patch")).toBeTruthy();
    expect(screen.getByText("Mod applied successfully")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Collapse mods for Sample Game" }));
    rerender(<DownloadsPage downloads={[{ ...failed, status: "completed", error: null }]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByText("Community Patch")).toBeNull();
  });

  it("opens completed library mod jobs when entering Downloads after application finishes", async () => {
    const completedMod: DownloadQueueItem = {
      id: "mod:1:0", kind: "mod", gameId: 1, gameName: "Sample Game", thumbnail: "",
      modId: 0, modName: "Applied Patch", status: "completed", bytesDownloaded: 100, totalBytes: 100,
      error: null, installDir: "C:\\Games\\Sample Game", phase: null, detail: null, phaseDetail: null,
    };
    const user = userEvent.setup();
    const { rerender } = render(<DownloadsPage downloads={[completedMod]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText("Applied Patch")).toBeTruthy();
    expect(screen.getByText("Mod applied successfully")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Collapse mods for Sample Game" }));
    rerender(<DownloadsPage downloads={[{ ...completedMod }]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByText("Applied Patch")).toBeNull();
  });

  it("shows separate extraction and mod-application progress", () => {
    const modDownload: DownloadQueueItem = {
      id: "mod:1:0",
      kind: "mod",
      gameId: 1,
      gameName: "Sample Game",
      thumbnail: "",
      modId: 0,
      modName: "Community Patch",
      status: "applying",
      bytesDownloaded: 100,
      totalBytes: 100,
      error: null,
      installDir: "C:\\Games\\Sample Game",
      phase: "applying-mods",
      detail: "Community Patch",
      phaseDetail: "Community Patch",
    };
    const { rerender } = render(
      <DownloadsPage downloads={[modDownload]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getByText("Applying")).toBeTruthy();
    expect(screen.getByText("Applying mod…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Pause/ })).toBeNull();

    const gameDownload: DownloadQueueItem = {
      id: "game:1",
      kind: "game",
      gameId: 1,
      gameName: "Sample Game",
      thumbnail: "",
      status: "downloading",
      bytesDownloaded: 100,
      totalBytes: 100,
      expectedBytes: 100,
      error: null,
      installDir: "C:\\Games\\Sample Game",
      phase: "extracting",
      detail: null,
      phaseDetail: null,
    };
    rerender(
      <DownloadsPage downloads={[gameDownload]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getByText("Extracting")).toBeTruthy();
    expect(screen.getByText("Extracting game archive…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel Sample Game" })).toBeNull();
  });

  it("estimates remaining download time from transfer progress", () => {
    const now = vi.spyOn(Date, "now");
    now.mockReturnValueOnce(1000).mockReturnValueOnce(3000);
    const download: DownloadQueueItem = {
      id: "game:1",
      kind: "game",
      gameId: 1,
      gameName: "Sample Game",
      thumbnail: "",
      status: "downloading",
      bytesDownloaded: 50,
      totalBytes: 100,
      expectedBytes: 100,
      error: null,
      installDir: "C:\\Games\\Sample Game",
      phase: null,
      detail: null,
      phaseDetail: null,
    };
    const { rerender } = render(
      <DownloadsPage downloads={[download]} onPause={vi.fn()} onResume={vi.fn()} onCancel={vi.fn()} />,
    );
    rerender(
      <DownloadsPage
        downloads={[{ ...download, bytesDownloaded: 60 }]}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText("Less than a minute remaining")).toBeTruthy();
    now.mockRestore();
  });
});


describe("page reload controls", () => {
  it("refetches catalog data from Home and game details", async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    await waitFor(() => expect((screen.getByRole("button", { name: "Reload page" }) as HTMLButtonElement).disabled).toBe(false));
    const initial = vi.mocked(api.refreshCatalog).mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Reload page" }));
    await waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledTimes(initial + 1));
    await user.click(container.querySelector(".game-card") as HTMLButtonElement);
    await user.click(screen.getByRole("button", { name: "Reload page" }));
    await waitFor(() => expect(api.refreshCatalog).toHaveBeenCalledTimes(initial + 2));
  });

  it("reverifies local records from Downloads and Library without deleting game files", async () => {
    const user = userEvent.setup();
    installed = [{ ...game, installDir: "C:\\Games\\Sample", gameRoot: "C:\\Games\\Sample", appliedModIds: [], running: false }];
    api.reverifyLocalGames = vi.fn().mockImplementation(async () => { installed = []; });
    render(<App />);
    await screen.findByRole("heading", { name: "Games" });
    await user.click(screen.getByRole("button", { name: "Library" }));
    expect(screen.getByText("Installed", { selector: ".installed-state" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Reload page" }));
    expect(await screen.findByText("No installed games")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Downloads" }));
    await user.click(screen.getByRole("button", { name: "Reload page" }));
    await waitFor(() => expect(api.reverifyLocalGames).toHaveBeenCalledTimes(2));
    expect(api.deleteGame).not.toHaveBeenCalled();
  });
});


describe("mod restoration integration", () => {
  it("restores the selected installed game and reloads cleared applied mods", async () => {
    installed = [{ ...game, installDir: "C:\\Games\\Sample", gameRoot: "C:\\Games\\Sample", running: false, appliedModIds: [0], mods: [{ name: "Applied Patch", download_links: { direct: "https://example.com/mod.zip" }, steps_to_apply: [] }] }];
    api.removeAllMods = vi.fn().mockImplementation(async () => { installed = installed.map((item) => ({ ...item, appliedModIds: [] })); });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Library" }));
    await user.click(await screen.findByLabelText("More options for Sample Game"));
    await user.click(screen.getByRole("menuitem", { name: "Mods" }));
    await user.click(screen.getByRole("button", { name: "Remove all mods" }));
    await user.click(screen.getByRole("button", { name: "Remove all mods" }));
    expect(await screen.findByRole("heading", { name: "All mods removed" })).toBeTruthy();
    expect(api.removeAllMods).toHaveBeenCalledWith(1);
    await user.click(screen.getByRole("button", { name: "Back to mods" }));
    const checkbox = screen.getByRole("checkbox", { name: "Applied Patch" }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(checkbox.disabled).toBe(false);
    expect(api.deleteGame).not.toHaveBeenCalled();
  });

  it("reports local verification errors and re-enables reload", async () => {
    api.reverifyLocalGames = vi.fn().mockRejectedValue(new Error("Cannot read game folder."));
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Downloads" }));
    await user.click(screen.getByRole("button", { name: "Reload page" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Cannot read game folder.");
    expect((screen.getByRole("button", { name: "Reload page" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
