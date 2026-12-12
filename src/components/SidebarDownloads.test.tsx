// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { DownloadQueueItem, GameDownloadQueueItem } from "../shared/types";
import { SidebarDownloads } from "./SidebarDownloads";
import { AppShell } from "./AppShell";

const game = (id: number, patch: Partial<GameDownloadQueueItem> = {}): GameDownloadQueueItem => ({
  id: `game:${id}`, gameId: id, gameName: `Game ${id}`, thumbnail: "", kind: "game", status: "downloading",
  bytesDownloaded: 25, totalBytes: 100, expectedBytes: null, error: null, phase: null,
  detail: null, phaseDetail: null, installDir: "C:\\Games", ...patch,
});
afterEach(cleanup);

it("keeps the first active game selected across queue reorderings and hands off when paused", () => {
  const { rerender } = render(<SidebarDownloads downloads={[game(1), game(2)]} active={false} onClick={vi.fn()} />);
  expect(screen.getByRole("progressbar", { name: "Downloading Game 1" }).getAttribute("aria-valuenow")).toBe("25");
  expect(screen.getByText("1/2")).toBeTruthy();
  rerender(<SidebarDownloads downloads={[game(2), game(1)]} active={false} onClick={vi.fn()} />);
  expect(screen.getByRole("progressbar", { name: "Downloading Game 1" })).toBeTruthy();
  expect(screen.getByText("1/2")).toBeTruthy();
  rerender(<SidebarDownloads downloads={[game(2), game(1, { status: "paused" })]} active={false} onClick={vi.fn()} />);
  expect(screen.getByRole("progressbar", { name: "Downloading Game 2" })).toBeTruthy();
  expect(screen.getByText("2/2")).toBeTruthy();
});

it.each(["completed", "failed", "cancelled", "paused"] as const)("restores Downloads after %s", (status) => {
  render(<SidebarDownloads downloads={[game(1, { status })]} active={true} onClick={vi.fn()} />);
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByRole("button", { name: "Downloads" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByText("Downloads")).toBeTruthy();
});

it("handles unknown totals and clamps progress", () => {
  const { rerender } = render(<SidebarDownloads downloads={[game(1, { totalBytes: 0 })]} active={false} onClick={vi.fn()} />);
  expect(screen.getByRole("progressbar").hasAttribute("aria-valuenow")).toBe(false);
  rerender(<SidebarDownloads downloads={[game(1, { bytesDownloaded: 200 })]} active={false} onClick={vi.fn()} />);
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
});

it("shows extraction and installation phases for updates and opens Downloads", async () => {
  const onClick = vi.fn();
  const { rerender } = render(<SidebarDownloads downloads={[game(1, { isUpdate: true, status: "applying", phase: "extracting", extractionProgress: 65 })]} active={false} onClick={onClick} />);
  expect(screen.getByRole("progressbar", { name: "Extracting Game 1" }).getAttribute("aria-valuenow")).toBe("65");
  await userEvent.setup().click(screen.getByRole("button", { name: "Downloads" }));
  expect(onClick).toHaveBeenCalledOnce();
  rerender(<SidebarDownloads downloads={[game(1, { status: "applying", phase: "finalizing" })]} active={false} onClick={onClick} />);
  expect(screen.getByRole("progressbar", { name: "Installing Game 1" })).toBeTruthy();
});

it("shows only the batch count and progress without highlighting or a download icon", () => {
  render(<SidebarDownloads downloads={[game(1, { status: "applying", phase: "extracting", extractionProgress: 65 })]} active={true} onClick={vi.fn()} />);
  const button = screen.getByRole("button", { name: "Downloads" });
  expect(button.textContent).toBe("1/1");
  expect(button.querySelector("svg")).toBeNull();
  expect(button.classList.contains("active")).toBe(false);
  expect(screen.queryByText("65%")).toBeNull();
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("65");
});

it("retains completed batch members and resets the counter for the next batch", () => {
  const { rerender } = render(<SidebarDownloads downloads={[game(1), game(2)]} active={false} onClick={vi.fn()} />);
  rerender(<SidebarDownloads downloads={[game(2), game(1, { status: "completed" })]} active={false} onClick={vi.fn()} />);
  expect(screen.getByText("2/2")).toBeTruthy();
  rerender(<SidebarDownloads downloads={[game(2, { status: "completed" })]} active={false} onClick={vi.fn()} />);
  expect(screen.queryByRole("progressbar")).toBeNull();
  rerender(<SidebarDownloads downloads={[game(2, { status: "completed" }), game(3)]} active={false} onClick={vi.fn()} />);
  expect(screen.getByText("1/1")).toBeTruthy();
});

it("adds newly started games to the current batch", () => {
  const { rerender } = render(<SidebarDownloads downloads={[game(1)]} active={false} onClick={vi.fn()} />);
  expect(screen.getByText("1/1")).toBeTruthy();
  rerender(<SidebarDownloads downloads={[game(2), game(1)]} active={false} onClick={vi.fn()} />);
  expect(screen.getByText("1/2")).toBeTruthy();
});

it("does not replace Downloads for standalone mod jobs", () => {
  const mod: DownloadQueueItem = { ...game(1), kind: "mod", modId: 0, modName: "Patch" };
  render(<SidebarDownloads downloads={[mod]} active={false} onClick={vi.fn()} />);
  expect(screen.queryByRole("progressbar")).toBeNull();
});

it("places Downloads after the primary navigation in the sidebar", () => {
  const noop = vi.fn();
  const { container } = render(<AppShell page="home" search="" showSearch={true} downloads={[]}
    authState={{ status: "anonymous", email: null, message: null }} maximized={false}
    onNavigate={noop} onSearch={noop} onOpenProfile={noop} onMinimize={noop} onToggleMaximize={noop} onClose={noop}>Content</AppShell>);
  const sidebar = container.querySelector(".sidebar")!;
  expect(sidebar.lastElementChild).toBe(screen.getByRole("button", { name: "Downloads" }));
  expect(screen.getByRole("navigation").textContent).toBe("HomeLibrary");
});
