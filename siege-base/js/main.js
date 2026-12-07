import { initAudio, playMusic, playSfx } from "./audio.js";
import { loadClasses, renderClassCards } from "./classes.js";
import { createGame } from "./game.js";

let config, game = null;

function show(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.toggle("active", s.id === id));
  if (id !== "screen-game" && game) { game.stop(); game = null; }
}

async function loadSprite(cls) {
  try {
    const data = await (await fetch(cls.sprite)).json();
    const img = new Image(); img.src = data.image; await img.decode();
    return { img, data };
  } catch { return null; } // falls back to coloured rectangles
}

async function startGame(cls) {
  const sprite = await loadSprite(cls);
  show("screen-game");
  playMusic("gameMusic");
  game = createGame(document.getElementById("game"), cls, config, sprite);
  game.start();
}

async function boot() {
  config = await (await fetch("data/config.json")).json();
  initAudio(config.audio);
  const classes = await loadClasses();
  renderClassCards(classes, (id, cls) => startGame(cls));

  document.querySelectorAll("[data-goto]").forEach(b =>
    b.addEventListener("click", () => {
      playSfx("click");
      if (b.dataset.goto === "screen-classes") playMusic("menuMusic"); // browsers need a click before audio
      show(b.dataset.goto);
    }));
  window.addEventListener("keydown", e => { if (e.code === "Escape") show("screen-title"); });
}

boot().catch(err => {
  document.getElementById("app").innerHTML =
    "<p>Could not load game data. Run a local server (see README), don't open the file directly.</p>";
  console.error(err);
});
