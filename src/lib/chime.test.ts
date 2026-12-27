// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";

import { playChime, unlockChime } from "./chime";

afterEach(() => vi.unstubAllGlobals());

it("beeps once a tap has unlocked sound, and again after the phone suspends it", () => {
  const start = vi.fn();
  const contexts: { state: string }[] = [];
  const node = { connect: (next: unknown) => next };

  vi.stubGlobal(
    "AudioContext",
    class {
      state = "suspended";
      currentTime = 0;
      destination = node;
      constructor() {
        contexts.push(this);
      }
      async resume() {
        this.state = "running";
      }
      createOscillator = () => ({ ...node, frequency: { value: 0 }, start, stop: vi.fn() });
      createGain = () => ({
        ...node,
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      });
    },
  );

  playChime();
  expect(start).not.toHaveBeenCalled();

  unlockChime();
  playChime();
  expect(start).toHaveBeenCalledTimes(2);

  contexts[0].state = "suspended";
  playChime();
  playChime();
  expect(start).toHaveBeenCalledTimes(4);
});
