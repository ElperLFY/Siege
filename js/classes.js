import { playSfx } from "./audio.js";

const STAT_MAX = { hp: 150, speed: 280, damage: 22, attackSpeed: 2.5 };
const LABELS = { hp: "Health", speed: "Speed", damage: "Damage", attackSpeed: "Atk speed" };

export async function loadClasses() {
  const res = await fetch("data/classes.json");
  return res.json();
}

export function renderClassCards(classes, onPick) {
  const list = document.getElementById("class-list");
  list.innerHTML = "";
  for (const [id, c] of Object.entries(classes)) {
    const card = document.createElement("button");
    card.className = "card";
    card.style.setProperty("--accent", c.color);
    card.style.setProperty("--bg", `url("${c.image}")`);
    const bars = Object.keys(LABELS).map(k => `
      <div class="stat"><span>${LABELS[k]}</span>
      <div class="bar"><i style="width:${Math.min(100, c.stats[k] / STAT_MAX[k] * 100)}%"></i></div></div>`).join("");
    card.innerHTML = `<span class="kanji">${c.kanji}</span><h3>${c.name}</h3><p>${c.description}</p>${bars}`;
    card.addEventListener("click", () => { playSfx("click"); onPick(id, c); });
    list.appendChild(card);
  }
}
