import { playSfx } from "./audio.js";

// 2.5D arena: y = depth on the floor, z = height in the air. Space jumps over enemies.
export function createGame(canvas, cls, config, sprite) {
  const ctx = canvas.getContext("2d");
  const { width: W, height: H } = config.canvas;
  const horizon = config.world.horizonY;
  const s = cls.stats;
  const GRAVITY = 1600, JUMP = 560;
  const ATK_TIME = Math.min(0.5, 1 / s.attackSpeed);
  // Lower walk speed represents greater character weight, so heavy classes hit harder.
  const LIGHT_CLASS_SPEED = 260, HEAVY_CLASS_SPEED = 150;
  const weight = Math.max(0, Math.min(1, (LIGHT_CLASS_SPEED - s.speed) / (LIGHT_CLASS_SPEED - HEAVY_CLASS_SPEED)));
  const SLAM_DAMAGE = Math.round(18 + weight * 32);
  const SLAM_RADIUS = 115;
  const keys = new Set();
  let player, enemies, blood, popups, shockwaves, spawnT, kills, raf = 0, last = 0;

  function reset() {
    keys.clear();
    player = { x: W / 2, y: H * 0.7, z: 0, vz: 0, hp: s.hp, cd: 0, swing: 0, face: 1, inv: 0, t: 0, atk: 0, moving: false, crouching: false, slam: false, dying: 0 };
    enemies = []; blood = []; popups = []; shockwaves = []; spawnT = 1; kills = 0;
  }

  const onDown = e => {
    const alreadyDown = keys.has(e.code);
    keys.add(e.code);
    if (e.code === "Space") { e.preventDefault(); if (!alreadyDown) jump(); }
    if (e.code === "ControlLeft" || e.code === "ControlRight") {
      e.preventDefault();
      if (!alreadyDown && player.z > 0) downSlam();
    }
    if (e.code === "KeyJ" && !alreadyDown) attack();
  };
  const onUp = e => keys.delete(e.code);
  const onClick = () => attack();

  function jump() {
    if (player.z > 0 || player.dying) return;
    player.vz = JUMP;
  }

  function downSlam() {
    if (player.z <= 0 || player.slam || player.dying) return;
    player.slam = true;
    player.crouching = false;
    player.vz = -1250;
  }

  function resolveDownSlam() {
    if (!player.slam) return;
    player.slam = false;
    shockwaves.push({ x: player.x, y: player.y, r: SLAM_RADIUS, t: 0.38 });
    let hits = 0;
    for (const e of enemies) {
      const d = Math.hypot(e.x - player.x, (e.y - player.y) * 1.6);
      if (e.hp > 0 && d <= SLAM_RADIUS) {
        e.hp -= SLAM_DAMAGE;
        hits++;
        popups.push({ x: e.x, y: e.y - 60, text: String(SLAM_DAMAGE), t: 0.75 });
        splat(e.x, e.y, 16);
        if (e.hp <= 0) { kills++; splat(e.x, e.y, 24); }
      }
    }
    if (!hits) popups.push({ x: player.x, y: player.y - 85, text: "SLAM", t: 0.55 });
    playSfx("hit");
  }

  function splat(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, v = 80 + Math.random() * 220;
      blood.push({ x, y, z: 20 + Math.random() * 20, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.4, vz: 120 + Math.random() * 260, stain: false });
    }
  }

  function attack() {
    if (player.cd > 0 || player.dying) return;
    player.cd = 1 / s.attackSpeed;
    player.swing = 0.15;
    player.atk = ATK_TIME; player.t = 0;
    playSfx("attack");
    for (const e of enemies) {
      if (e.hp > 0 && Math.hypot(e.x - player.x, (e.y - player.y) * 1.6) < s.range) {
        e.hp -= s.damage;
        popups.push({ x: e.x, y: e.y - 60, text: s.damage, t: 0.6 });
        splat(e.x, e.y, 10);
        playSfx("hit");
        if (e.hp <= 0) { kills++; splat(e.x, e.y, 24); }
      }
    }
  }

  function update(dt) {
    if (player.dying) { player.dying -= dt; player.t += dt; if (player.dying <= 0) reset(); return; }
    player.crouching = player.z === 0 && (keys.has("ControlLeft") || keys.has("ControlRight"));
    const dx = (keys.has("KeyD") || keys.has("ArrowRight")) - (keys.has("KeyA") || keys.has("ArrowLeft"));
    const dy = (keys.has("KeyS") || keys.has("ArrowDown")) - (keys.has("KeyW") || keys.has("ArrowUp"));
    player.moving = !!(dx || dy);
    if (dx || dy) {
      const len = Math.hypot(dx, dy);
      const moveSpeed = s.speed * (player.crouching ? 0.45 : 1);
      player.x += dx / len * moveSpeed * dt;
      player.y += dy / len * moveSpeed * dt * 0.6;
      if (dx) player.face = dx;
    }
    player.x = Math.max(20, Math.min(W - 20, player.x));
    player.y = Math.max(horizon + 40, Math.min(H - 20, player.y));

    // jump physics
    if (player.z > 0 || player.vz > 0) {
      player.vz -= GRAVITY * dt;
      player.z += player.vz * dt;
      if (player.z <= 0) {
        player.z = 0; player.vz = 0;
        resolveDownSlam();
      }
    }
    player.cd -= dt; player.swing -= dt; player.inv -= dt; player.atk -= dt; player.t += dt;

    // enemies
    spawnT -= dt;
    if (spawnT <= 0 && enemies.length < 6) {
      spawnT = 1.8;
      enemies.push({ x: Math.random() < 0.5 ? 10 : W - 10, y: horizon + 50 + Math.random() * (H - horizon - 70), hp: 30 });
    }
    for (const e of enemies) {
      const ax = player.x - e.x, ay = (player.y - e.y) * 1.6, d = Math.hypot(ax, ay) || 1;
      e.x += ax / d * 70 * dt; e.y += ay / d * 70 * dt * 0.6;
      // enemies only hurt you if you are NOT above them
      if (player.z < 35 && d < 30 && player.inv <= 0) {
        player.hp -= 10; player.inv = 0.8;
        splat(player.x, player.y, 14);
      }
    }
    enemies = enemies.filter(e => e.hp > 0);
    if (player.hp <= 0 && !player.dying) { player.dying = 1; player.t = 0; }

    for (const b of blood) {
      if (b.stain) continue;
      b.x += b.vx * dt; b.y += b.vy * dt; b.vz -= 900 * dt; b.z += b.vz * dt;
      if (b.z <= 0) { b.z = 0; b.stain = true; }
    }
    if (blood.length > 600) blood.splice(0, blood.length - 600);
    for (const p of popups) { p.t -= dt; p.y -= 30 * dt; }
    popups = popups.filter(p => p.t > 0);
    for (const wave of shockwaves) wave.t -= dt;
    shockwaves = shockwaves.filter(wave => wave.t > 0);
  }

  function drawEntity(e, color, w, h, flash) {
    const k = 0.7 + (e.y - horizon) / (H - horizon) * 0.5;
    const z = e.z || 0, sh = 1 - Math.min(0.5, z / 300);
    ctx.fillStyle = "rgba(0,0,0,.5)";
    ctx.beginPath(); ctx.ellipse(e.x, e.y, w * k * 0.7 * sh, 8 * k * sh, 0, 0, 7); ctx.fill();
    ctx.fillStyle = flash ? "#fff" : color;
    ctx.fillRect(e.x - w * k / 2, e.y - z - h * k, w * k, h * k);
    return k;
  }

  function drawSprite(flash) {
    const A = sprite.data.anims;
    const name = player.dying ? "death" : player.atk > 0 ? "attack" : (player.crouching || player.z > 0 || player.slam) ? "crouch" : player.moving ? "run" : "turn";
    const L = A[name];
    let i = 0;
    if (name === "attack") i = Math.floor((1 - player.atk / ATK_TIME) * L.length);
    else if (name === "death") i = Math.floor(player.t * L.length);
    else if (name === "crouch") i = player.crouching && player.z === 0 ? 3 : player.vz > 0 ? 1 : 3;
    else if (name === "run") i = Math.floor(player.t * 12) % L.length;
    const f = sprite.data.frames[L[Math.max(0, Math.min(L.length - 1, i))]];
    const k = (0.7 + (player.y - horizon) / (H - horizon) * 0.5) * 0.85;
    const sh = 1 - Math.min(0.5, player.z / 300);
    ctx.fillStyle = "rgba(0,0,0,.5)";
    ctx.beginPath(); ctx.ellipse(player.x, player.y, 26 * k * sh, 8 * k * sh, 0, 0, 7); ctx.fill();
    ctx.save();
    ctx.globalAlpha = flash ? 0.45 : 1;
    ctx.translate(player.x, player.y - player.z);
    ctx.scale(player.face * k, k); // sprites face right; mirror when moving left
    ctx.drawImage(sprite.img, f.x, f.y, f.w, f.h, -f.ax, -f.ay, f.w, f.h);
    ctx.restore();
  }

  function draw() {
    // night sky with a huge blood moon
    ctx.fillStyle = "#12070a"; ctx.fillRect(0, 0, W, horizon);
    ctx.fillStyle = "#a30f1b"; ctx.beginPath(); ctx.arc(W * 0.72, horizon - 30, 90, 0, 7); ctx.fill();
    ctx.fillStyle = "#d1121f"; ctx.beginPath(); ctx.arc(W * 0.72, horizon - 30, 72, 0, 7); ctx.fill();
    // floor
    const g = ctx.createLinearGradient(0, horizon, 0, H);
    g.addColorStop(0, "#1f0d10"); g.addColorStop(1, "#34171a");
    ctx.fillStyle = g; ctx.fillRect(0, horizon, W, H - horizon);
    ctx.strokeStyle = "rgba(238,227,209,.05)";
    for (let i = -10; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 40, horizon); ctx.lineTo(W / 2 + i * 140, H); ctx.stroke(); }
    // blood stains on the floor
    ctx.fillStyle = "rgba(142,11,22,.8)";
    for (const b of blood) if (b.stain) ctx.fillRect(b.x, b.y, 4, 2);

    const list = [{ e: player, c: cls.color, w: 34, h: player.crouching && player.z === 0 ? 34 : 54, f: player.inv > 0.6 }, ...enemies.map(e => ({ e, c: "#3a0d12", w: 32, h: 50 }))];
    list.sort((a, b) => a.e.y - b.e.y);
    for (const o of list) (o.e === player && sprite) ? drawSprite(o.f) : drawEntity(o.e, o.c, o.w, o.h, o.f);
    // Expanding impact ring for the down slam.
    for (const wave of shockwaves) {
      const progress = 1 - wave.t / 0.38;
      ctx.strokeStyle = "rgba(238,227,209," + (1 - progress).toFixed(2) + ")";
      ctx.lineWidth = 6 * (1 - progress) + 1;
      ctx.beginPath();
      ctx.ellipse(wave.x, wave.y, wave.r * progress, wave.r * 0.52 * progress, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // flying blood
    ctx.fillStyle = "#c4121f";
    for (const b of blood) if (!b.stain) ctx.fillRect(b.x, b.y - b.z, 3, 3);
    if (player.swing > 0 && !sprite) {
      ctx.strokeStyle = "#eee3d1"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(player.x + player.face * 20, player.y - player.z - 28, s.range * 0.6, player.face > 0 ? -1 : 2.1, player.face > 0 ? 1 : 4.2); ctx.stroke();
    }
    ctx.font = "800 20px serif"; ctx.fillStyle = "#eee3d1";
    for (const p of popups) ctx.fillText(p.text, p.x - 8, p.y);
    ctx.fillStyle = "#000"; ctx.fillRect(14, 14, 204, 16);
    ctx.fillStyle = cls.color; ctx.fillRect(16, 16, 200 * Math.max(0, player.hp) / s.hp, 12);
    ctx.fillStyle = "#eee3d1"; ctx.fillText(`${cls.kanji}  ${cls.name}   Kills: ${kills}`, 16, 52);
  }

  function loop(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    update(dt); draw();
    raf = requestAnimationFrame(loop);
  }

  return {
    start() {
      reset();
      window.addEventListener("keydown", onDown); window.addEventListener("keyup", onUp);
      canvas.addEventListener("click", onClick);
      raf = requestAnimationFrame(loop);
    },
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onDown); window.removeEventListener("keyup", onUp);
      canvas.removeEventListener("click", onClick);
      keys.clear();
    }
  };
}
