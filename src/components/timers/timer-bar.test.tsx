// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useTimers } from "@/hooks/use-timers";
import { playChime, unlockChime } from "@/lib/chime";

import { TimerBar } from "./timer-bar";

vi.mock("@/lib/chime", () => ({ playChime: vi.fn(), unlockChime: vi.fn() }));

const request = vi.fn();
const release = vi.fn();

function Starter() {
  const { start } = useTimers();

  return (
    <>
      <button type="button" onClick={() => start({ id: "a", label: "Rice", seconds: 120 })}>
        start rice
      </button>
      <button type="button" onClick={() => start({ id: "b", label: "Beans", seconds: 5400 })}>
        start beans
      </button>
    </>
  );
}

function renderBar() {
  return render(
    <>
      <Starter />
      <TimerBar />
    </>,
  );
}

function tap(name: string) {
  // Fake timers and userEvent's own delays deadlock, and nothing here depends on pointer detail.
  fireEvent.click(screen.getByRole("button", { name }));
}

function pass(seconds: number) {
  act(() => vi.advanceTimersByTime(seconds * 1000));
}

function row(label: string) {
  return screen
    .getByRole("button", { name: `Add 1 minute to ${label}` })
    .closest("li") as HTMLElement;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-27T18:00:00Z") });
  vi.mocked(playChime).mockClear();
  request.mockReset().mockResolvedValue({ release });
  release.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("TimerBar", () => {
  it("shows nothing until a timer starts", () => {
    renderBar();

    expect(screen.queryByRole("region", { name: "Timers" })).toBeNull();
  });

  it("counts several timers down at once", () => {
    renderBar();
    tap("start rice");
    tap("start beans");
    pass(61);

    expect(row("Rice")).toHaveTextContent("0:59");
    expect(row("Beans")).toHaveTextContent("1:28:59");
  });

  it("lists the soonest to end first, so a finished one is never scrolled out of view", () => {
    renderBar();
    tap("start beans");
    tap("start rice");

    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Rice");
  });

  it("does not restart a timer that is already running", () => {
    renderBar();
    tap("start rice");
    pass(60);
    tap("start rice");

    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(row("Rice")).toHaveTextContent("1:00");
  });

  it("picks a running timer back up after a reload", () => {
    const { unmount } = renderBar();

    tap("start rice");
    unmount();
    pass(30);
    renderBar();

    expect(row("Rice")).toHaveTextContent("1:30");
  });

  it("says Done and chimes for a minute, then goes quiet with the row still there", () => {
    renderBar();
    tap("start rice");
    pass(119);
    expect(playChime).not.toHaveBeenCalled();

    pass(2);
    expect(within(row("Rice")).getByRole("alert")).toHaveTextContent("Rice Done");
    expect(playChime).toHaveBeenCalled();

    pass(61);
    vi.mocked(playChime).mockClear();
    pass(30);
    expect(playChime).not.toHaveBeenCalled();
    expect(row("Rice")).toHaveTextContent("Done");
  });

  it("keeps chiming, not just once", () => {
    renderBar();
    tap("start rice");
    pass(121);
    vi.mocked(playChime).mockClear();
    pass(10);

    expect(playChime).toHaveBeenCalledTimes(5);
  });

  it("unlocks sound on a tap anywhere, for a timer picked up after a reload", () => {
    renderBar();
    tap("start rice");
    vi.mocked(unlockChime).mockClear();
    fireEvent.pointerUp(document.body);

    expect(unlockChime).toHaveBeenCalled();
  });

  it("chimes on return when the timer ended long before the page noticed", () => {
    const { unmount } = renderBar();

    tap("start rice");
    unmount();
    pass(600);
    renderBar();
    pass(1);

    expect(playChime).toHaveBeenCalled();
  });

  it("stops chiming when the finished timer is dismissed", () => {
    renderBar();
    tap("start rice");
    pass(121);
    tap("Dismiss Rice");
    vi.mocked(playChime).mockClear();
    pass(10);

    expect(playChime).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Timers" })).toBeNull();
  });

  it("adds a minute to what is left, and a minute from now once done", () => {
    renderBar();
    tap("start rice");
    pass(60);
    tap("Add 1 minute to Rice");
    pass(1);
    expect(row("Rice")).toHaveTextContent("1:59");

    pass(180);
    expect(row("Rice")).toHaveTextContent("Done");
    tap("Add 1 minute to Rice");
    pass(1);
    expect(row("Rice")).toHaveTextContent("0:59");

    vi.mocked(playChime).mockClear();
    pass(60);
    expect(playChime).toHaveBeenCalled();
  });

  it("starts a finished timer over when its time is tapped again", () => {
    renderBar();
    tap("start rice");
    pass(121);
    tap("start rice");
    pass(1);

    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(row("Rice")).toHaveTextContent("1:59");
  });

  it("cancels one timer and leaves the other", () => {
    renderBar();
    tap("start rice");
    tap("start beans");
    tap("Cancel Rice");

    expect(screen.queryByText("Rice")).toBeNull();
    expect(row("Beans")).toBeInTheDocument();
  });

  it("keeps the screen awake while a timer runs, and lets it sleep after the chime", async () => {
    renderBar();
    expect(request).not.toHaveBeenCalled();

    tap("start rice");
    await act(async () => {});
    expect(request).toHaveBeenCalledWith("screen");
    expect(release).not.toHaveBeenCalled();

    pass(121);
    expect(release).not.toHaveBeenCalled();
    pass(61);
    expect(release).toHaveBeenCalled();
  });
});
