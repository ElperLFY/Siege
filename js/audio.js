// Audio manager. Missing files are ignored, so the game runs before you add sounds.
let cfg = null, music = null;
const cache = {};

export function initAudio(audioConfig) { cfg = audioConfig; }

export function playMusic(key) {
  if (!cfg) return;
  if (music) music.pause();
  music = new Audio(cfg[key]);
  music.loop = true;
  music.volume = cfg.musicVolume;
  music.play().catch(() => {});
}

export function playSfx(name) {
  if (!cfg || !cfg.sfx[name]) return;
  cache[name] ??= new Audio(cfg.sfx[name]);
  const a = cache[name].cloneNode();
  a.volume = cfg.sfxVolume;
  a.play().catch(() => {});
}
