let context: AudioContext | null = null;

/** Browsers block sound until the page is tapped, so call this from a tap or key press. */
export function unlockChime() {
  if (typeof AudioContext === "undefined") {
    return;
  }

  context ??= new AudioContext();
  // A refusal leaves the page silent until the next tap tries again; the bar still says Done.
  void context.resume().catch(() => {});
}

/** Two short beeps and a buzz. Silent on a page nobody has tapped yet. */
export function playChime() {
  if (navigator.userActivation?.hasBeenActive) {
    // Missing on iPhones.
    navigator.vibrate?.([300, 150, 300]);
  }

  if (context === null) {
    return;
  }

  // A phone suspends sound while it sleeps. If the page may resume it, the next beep is heard.
  if (context.state !== "running") {
    unlockChime();
    return;
  }

  for (const delay of [0, 0.25]) {
    const start = context.currentTime + delay;
    const tone = context.createOscillator();
    const volume = context.createGain();

    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.5, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.2);
  }
}
