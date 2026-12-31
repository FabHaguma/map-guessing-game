// Short synthesised sounds, so there are no audio files to download.
let context;

function note(frequency, at, length, { type = 'triangle', volume = 0.12 } = {}) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const start = context.currentTime + at;
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + length);
}

const SOUNDS = {
  correct: () => { note(587, 0, 0.16); note(880, 0.08, 0.26); },
  wrong: () => { note(196, 0, 0.2, { type: 'sine', volume: 0.2 }); note(147, 0.09, 0.26, { type: 'sine', volume: 0.2 }); },
  round: () => [523, 659, 784, 1047].forEach((f, i) => note(f, 0.16 + i * 0.1, 0.4)),
};

export function play(name) {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') context.resume();
    SOUNDS[name]();
  } catch {
    // Sound is a bonus: a browser that blocks it should not break the game.
  }
}
