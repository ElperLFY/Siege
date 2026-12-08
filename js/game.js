import { playSfx } from "./audio.js";

// 2.5D arena: y = depth on the floor, z = height in the air. Space jumps over enemies.
export function createGame(canvas, cls, config, sprite) {
  const ctx = canvas.getContext("2d");
  const BASE_W = config.canvas.width, BASE_H = config.canvas.height;
  let W = BASE_W, H = BASE_H, horizon = config.world.horizonY, worldScale = 1, pixelRatio = 1;
  const s = cls.stats;
  const isSamurai = String(cls.name || "").toLowerCase() === "samurai";
  const isKnight = String(cls.name || "").toLowerCase() === "knight";
  const GRAVITY = 1600, JUMP = 560;
  const ATK_TIME = Math.min(0.5, 1 / s.attackSpeed);
  // The atlas turn strip runs from front-facing to back-facing.
  const TURN_SPEED = Math.PI / 0.28;
  // Lower walk speed is the weight proxy: slower classes deliver heavier slams.
  const LIGHT_CLASS_SPEED = 260, HEAVY_CLASS_SPEED = 150;
  const weight = Math.max(0, Math.min(1, (LIGHT_CLASS_SPEED - s.speed) / (LIGHT_CLASS_SPEED - HEAVY_CLASS_SPEED)));
  const SLAM_DAMAGE = Math.round(18 + weight * 32);
  const SLAM_RADIUS = 115;
  const SLAM_COOLDOWN = 3.0;
  const keys = new Set();
  const ZOMBIE_TYPES = [
    { id: "shambler", label: "SHAMBLER", spawnWeight: 44, hp: 36, speed: 55, damage: 8, width: 32, height: 50, color: "#3a0d12" },
    { id: "runner", label: "RUNNER", spawnWeight: 28, hp: 22, speed: 122, damage: 7, width: 25, height: 44, color: "#8f2630" },
    { id: "brute", label: "BRUTE", spawnWeight: 18, hp: 90, speed: 38, damage: 22, width: 48, height: 64, color: "#54232a" },
    { id: "stalker", label: "STALKER", spawnWeight: 10, hp: 48, speed: 82, damage: 13, width: 30, height: 56, color: "#81705c" }
  ];
  let player, enemies, blood, popups, shockwaves, spawnT, kills;
  let level = 1, levelKills = 0, levelQuota = 8, levelSpawned = 0;
  let gateOpen = false, gateOpening = 0, transitionPhase = "", transitionTimer = 0;
  let thrownSword = null, swordCooldown = 0, slamCooldown = 0;
  let raf = 0, last = 0;

  function chooseZombieType() {
    const weights = level >= 4 ? [0, 0, 55, 45]
      : level === 3 ? [14, 8, 39, 39]
      : level === 2 ? [32, 18, 27, 23]
      : [44, 28, 18, 10];
    const roll = Math.random() * weights.reduce((sum, value) => sum + value, 0);
    let total = 0;
    for (let i = 0; i < ZOMBIE_TYPES.length; i++) {
      total += weights[i];
      if (roll < total) return ZOMBIE_TYPES[i];
    }
    return ZOMBIE_TYPES[ZOMBIE_TYPES.length - 1];
  }

  function gatePosition() {
    // The gate is fixed to the far wall, just beyond the playable floor edge.
    return { x: W / 2, y: horizon + 40 * worldScale };
  }

  function beginLevel(nextLevel) {
    level = nextLevel;
    levelKills = 0;
    levelQuota = 8 + (level - 1) * 4;
    levelSpawned = 0;
    gateOpen = false;
    gateOpening = 0;
    thrownSword = null;
    swordCooldown = 0;
    slamCooldown = 0;
    enemies = [];
    blood = [];
    popups = [];
    shockwaves = [];
    spawnT = 0.65;
    keys.clear();
    if (player) {
      player.x = W / 2;
      player.y = H * 0.74;
      player.z = 0;
      player.vz = 0;
      player.slam = false;
      player.crouching = false;
      player.inv = 1.2;
      player.cd = 0;
      player.swing = 0;
      player.atk = 0;
      player.t = 0;
    }
  }

  function damageEnemy(enemy, amount) {
    if (enemy.hp <= 0) return;
    enemy.hp -= amount;
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      levelKills++;
      kills++;
      splat(enemy.x, enemy.y, 24);
    }
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const nextW = Math.max(240, Math.round(rect.width || window.innerWidth || BASE_W));
    const nextH = Math.max(240, Math.round(rect.height || window.innerHeight || BASE_H));
    const oldW = W, oldH = H, oldScale = worldScale;
    W = nextW; H = nextH;
    worldScale = Math.max(0.75, Math.min(1.8, Math.min(W / BASE_W, H / BASE_H)));
    horizon = H * (config.world.horizonY / BASE_H);
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * pixelRatio);
    canvas.height = Math.round(H * pixelRatio);
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    if (player && oldW > 0 && oldH > 0) {
      const sx = W / oldW, sy = H / oldH, scaleRatio = worldScale / oldScale;
      player.x *= sx; player.y *= sy;
      player.z *= scaleRatio; player.vz *= scaleRatio;
      for (const e of enemies) { e.x *= sx; e.y *= sy; }
      for (const b of blood) { b.x *= sx; b.y *= sy; b.vx *= sx; b.vy *= sy; b.vz *= scaleRatio; }
      for (const popup of popups) { popup.x *= sx; popup.y *= sy; }
      for (const wave of shockwaves) { wave.x *= sx; wave.y *= sy; wave.r *= Math.min(sx, sy); }
    }
  }

  function reset() {
    keys.clear();
    player = { x: W / 2, y: H * 0.74, z: 0, vz: 0, hp: s.hp, cd: 0, swing: 0, face: 1, facingAngle: 0, targetFacingAngle: 0, turning: false, inv: 0, t: 0, atk: 0, moving: false, crouching: false, slam: false, dying: 0 };
    kills = 0;
    transitionPhase = "";
    transitionTimer = 0;
    beginLevel(1);
  }

  function angleDelta(from, to) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
  }

  const onDown = e => {
    const alreadyDown = keys.has(e.code);
    keys.add(e.code);
    if (e.code === "Space") { e.preventDefault(); if (!alreadyDown) jump(); }
    if (e.code === "ControlLeft" || e.code === "ControlRight" || e.code === "KeyC") {
      if (player.z > 0) {
        e.preventDefault();
        if (!alreadyDown) downSlam();
      }
    }
    if (e.code === "KeyJ" && !alreadyDown) attack();
    if ((e.code === "Digit1" || e.code === "Numpad1") && !alreadyDown) {
      e.preventDefault();
      useSwordAbility();
    }
  };
  const onUp = e => keys.delete(e.code);
  const onClick = () => attack();

  function jump() {
    if (player.z > 0 || player.dying) return;
    player.vz = JUMP * worldScale;
  }

  function downSlam() {
    if (player.z <= 0 || player.slam || player.dying || slamCooldown > 0) return;
    player.slam = true;
    player.crouching = false;
    slamCooldown = SLAM_COOLDOWN;
    player.vz = -1250 * worldScale;
  }

  function resolveDownSlam() {
    if (!player.slam) return;
    player.slam = false;
    shockwaves.push({ x: player.x, y: player.y, r: SLAM_RADIUS * worldScale, t: 0.38 });
    let hits = 0;
    for (const e of enemies) {
      const d = Math.hypot(e.x - player.x, (e.y - player.y) * 1.6);
      if (e.hp > 0 && d <= SLAM_RADIUS * worldScale) {
        damageEnemy(e, SLAM_DAMAGE);
        hits++;
        popups.push({ x: e.x, y: e.y - 60, text: String(SLAM_DAMAGE), t: 0.75 });
        splat(e.x, e.y, 16);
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
      if (e.hp > 0 && Math.hypot(e.x - player.x, (e.y - player.y) * 1.6) < s.range * worldScale) {
        damageEnemy(e, s.damage);
        popups.push({ x: e.x, y: e.y - 60, text: s.damage, t: 0.6 });
        splat(e.x, e.y, 10);
        playSfx("hit");
      }
    }
  }

  function useSwordAbility() {
    if (!isSamurai || player.dying || player.slam || thrownSword || swordCooldown > 0) return;
    const directionX = Math.sin(player.facingAngle);
    // In this arena positive Y points toward the camera: angle 0 is forward.
    const directionY = Math.cos(player.facingAngle);
    thrownSword = {
      x: player.x + directionX * 28 * worldScale,
      y: player.y + directionY * 28 * worldScale,
      prevX: player.x,
      prevY: player.y,
      vx: directionX * 760 * worldScale,
      vy: directionY * 760 * worldScale,
      phase: "out",
      age: 0,
      hit: new Set()
    };
    swordCooldown = 3.2;
    player.atk = ATK_TIME;
    player.t = 0;
    playSfx("attack");
  }

  function distanceToSwordSegment(px, py, x1, y1, x2, y2) {
    const sx = x2 - x1, sy = (y2 - y1) * 1.6;
    const ex = px - x1, ey = (py - y1) * 1.6;
    const lengthSq = sx * sx + sy * sy;
    const t = lengthSq ? Math.max(0, Math.min(1, (ex * sx + ey * sy) / lengthSq)) : 0;
    return Math.hypot(ex - sx * t, ey - sy * t);
  }

  function hitEnemiesWithSword(blade, fromX, fromY, toX, toY) {
    const damage = Math.max(24, Math.round(s.damage * 2.5));
    for (const enemy of enemies) {
      if (enemy.hp <= 0 || blade.hit.has(enemy)) continue;
      const distance = distanceToSwordSegment(enemy.x, enemy.y, fromX, fromY, toX, toY);
      if (distance <= 42 * worldScale) {
        blade.hit.add(enemy);
        damageEnemy(enemy, damage);
        popups.push({ x: enemy.x, y: enemy.y - 60, text: String(damage), t: 0.7 });
        splat(enemy.x, enemy.y, 14);
        playSfx("hit");
      }
    }
  }

  function updateSword(dt) {
    if (!thrownSword) return;
    const blade = thrownSword;
    blade.age += dt;
    blade.prevX = blade.x;
    blade.prevY = blade.y;

    if (blade.phase === "out") {
      blade.x += blade.vx * dt;
      blade.y += blade.vy * dt;
      hitEnemiesWithSword(blade, blade.prevX, blade.prevY, blade.x, blade.y);
      if (blade.age >= 0.68 || blade.x < -60 || blade.x > W + 60 ||
          blade.y < horizon - 100 || blade.y > H + 60) {
        blade.phase = "return";
      }
      return;
    }

    // The return leg continuously steers toward the Samurai and can hit new targets.
    const dx = player.x - blade.x, dy = player.y - blade.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 28 * worldScale) {
      thrownSword = null;
      return;
    }
    const speed = 980 * worldScale;
    blade.vx = dx / distance * speed;
    blade.vy = dy / distance * speed;
    blade.x += blade.vx * dt;
    blade.y += blade.vy * dt;
    hitEnemiesWithSword(blade, blade.prevX, blade.prevY, blade.x, blade.y);
  }

  function update(dt) {
    if (transitionPhase) {
      transitionTimer -= dt;
      if (transitionTimer <= 0) {
        if (transitionPhase === "out") {
          beginLevel(level + 1);
          transitionPhase = "in";
          transitionTimer = 0.5;
        } else {
          transitionPhase = "";
          transitionTimer = 0;
        }
      }
      return;
    }
    if (player.dying) { player.dying -= dt; player.t += dt; if (player.dying <= 0) reset(); return; }
    player.crouching = player.z === 0 && (keys.has("ControlLeft") || keys.has("ControlRight") || keys.has("KeyC"));
    const dx = (keys.has("KeyD") || keys.has("ArrowRight")) - (keys.has("KeyA") || keys.has("ArrowLeft"));
    const dy = (keys.has("KeyS") || keys.has("ArrowDown")) - (keys.has("KeyW") || keys.has("ArrowUp"));
    player.moving = !!(dx || dy);
    if (dx || dy) {
      const len = Math.hypot(dx, dy);
      const moveSpeed = s.speed * worldScale * (player.crouching ? 0.45 : 1);
      player.x += dx / len * moveSpeed * dt;
      player.y += dy / len * moveSpeed * dt * 0.6;
      // atan2(dx, dy): 0 = toward the camera, PI = away from the camera.
      // This makes W/S as well as A/D update the character's actual facing.
      player.targetFacingAngle = Math.atan2(dx, dy);
    }

    // Rotate along the shortest angular path instead of snapping or flipping.
    const delta = angleDelta(player.facingAngle, player.targetFacingAngle);
    const step = TURN_SPEED * dt;
    player.turning = Math.abs(delta) > step + 0.005;
    player.facingAngle = player.turning
      ? player.facingAngle + Math.sign(delta) * step
      : player.targetFacingAngle;
    player.face = Math.sin(player.facingAngle) < 0 ? -1 : 1;
    // The masonry side walls and rear wall also act as solid arena boundaries.
    player.x = Math.max(68 * worldScale, Math.min(W - 68 * worldScale, player.x));
    player.y = Math.max(horizon + 42 * worldScale, Math.min(H - 20 * worldScale, player.y));

    // jump physics
    if (player.z > 0 || player.vz > 0) {
      player.vz -= GRAVITY * worldScale * dt;
      player.z += player.vz * dt;
      if (player.z <= 0) {
        player.z = 0; player.vz = 0;
        resolveDownSlam();
      }
    }
    player.cd -= dt; player.swing -= dt; player.inv -= dt; player.atk -= dt; player.t += dt;
    swordCooldown = Math.max(0, swordCooldown - dt);
    slamCooldown = Math.max(0, slamCooldown - dt);
    updateSword(dt);

    // Each level has a larger finite wave and tighter spawn pacing.
    spawnT -= dt;
    const maxAlive = Math.min(18, 6 + level * 2);
    const spawnInterval = Math.max(0.42, 1.5 - (level - 1) * 0.075);
    if (levelSpawned < levelQuota && spawnT <= 0 && enemies.length < maxAlive) {
      spawnT = spawnInterval;
      const type = chooseZombieType();
      const healthScale = 1 + (level - 1) * 0.18;
      const speedScale = 1 + Math.min(0.6, (level - 1) * 0.07);
      const damageScale = 1 + (level - 1) * 0.14;
      const sizeScale = 1 + Math.min(0.5, (level - 1) * 0.04);
      enemies.push({
        type: type.id, label: type.label,
        x: Math.random() < 0.5 ? 76 * worldScale : W - 76 * worldScale,
        y: horizon + 50 * worldScale + Math.random() * Math.max(1, H - horizon - 70 * worldScale),
        hp: Math.round(type.hp * healthScale), maxHp: Math.round(type.hp * healthScale),
        speed: type.speed * speedScale, damage: Math.round(type.damage * damageScale),
        width: type.width * sizeScale, height: type.height * sizeScale, color: type.color
      });
      levelSpawned++;
    }
    for (const e of enemies) {
      const ax = player.x - e.x, ay = (player.y - e.y) * 1.6, d = Math.hypot(ax, ay) || 1;
      e.x += ax / d * e.speed * worldScale * dt;
      e.y += ay / d * e.speed * worldScale * dt * 0.6;
      // Enemies only hurt you if you are NOT above them.
      if (player.z < 35 * worldScale && d < 30 * worldScale && player.inv <= 0) {
        player.hp -= e.damage; player.inv = 0.8;
        splat(player.x, player.y, 14);
      }
    }
    enemies = enemies.filter(e => e.hp > 0);

    if (levelKills >= levelQuota && enemies.length === 0) gateOpen = true;
    if (gateOpen) {
      gateOpening = Math.min(1, gateOpening + dt * 2.2);
      const gate = gatePosition();
      // The player approaches the doorway at the rear wall; they cannot walk behind or over it.
      if (gateOpening >= 0.98 && player.y <= horizon + 100 * worldScale &&
          Math.abs(player.x - gate.x) <= 58 * worldScale) {
        transitionPhase = "out";
        transitionTimer = 0.5;
        keys.clear();
      }
    }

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
    const k = (0.7 + (e.y - horizon) / (H - horizon) * 0.5) * worldScale;
    const z = e.z || 0, sh = 1 - Math.min(0.5, z / (300 * worldScale));
    ctx.fillStyle = "rgba(0,0,0,.5)";
    ctx.beginPath(); ctx.ellipse(e.x, e.y, w * k * 0.7 * sh, 8 * k * sh, 0, 0, 7); ctx.fill();
    ctx.fillStyle = flash ? "#fff" : color;
    ctx.fillRect(e.x - w * k / 2, e.y - z - h * k, w * k, h * k);
    if (e.type) {
      const barW = Math.max(28 * worldScale, w * k);
      const barH = Math.max(3, 4 * worldScale);
      const barY = e.y - z - h * k - 18 * worldScale;
      ctx.font = "bold " + Math.max(9, 10 * worldScale) + "px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#eee3d1";
      ctx.fillText(e.label, e.x, barY - 4 * worldScale);
      ctx.fillStyle = "#13090a";
      ctx.fillRect(e.x - barW / 2, barY, barW, barH);
      ctx.fillStyle = "#c4121f";
      ctx.fillRect(e.x - barW / 2, barY, barW * Math.max(0, e.hp) / e.maxHp, barH);
      ctx.textAlign = "start";
    }
    return k;
  }

  function drawSprite(flash) {
    const A = sprite.data.anims;
    const turnFrames = A.turn || [];
    const angle = ((player.facingAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    // The turn strip covers front -> side -> back. Mirroring supplies the
    // matching left-hand half of the 360-degree rotation.
    const mirror = angle > Math.PI;
    const stripAngle = mirror ? Math.PI * 2 - angle : angle;
    const turnPosition = turnFrames.length > 1
      ? stripAngle / Math.PI * (turnFrames.length - 1)
      : 0;
    const lowerTurnFrame = Math.floor(turnPosition);
    const upperTurnFrame = Math.min(turnFrames.length - 1, lowerTurnFrame + 1);
    const turnBlend = turnPosition - lowerTurnFrame;
    const isBackFacing = Math.cos(player.facingAngle) < -0.5;
    const isSideFacing = Math.abs(Math.cos(player.facingAngle)) <= 0.5;

    const k = (0.7 + (player.y - horizon) / (H - horizon) * 0.5) * 0.85 * worldScale;
    const sh = 1 - Math.min(0.5, player.z / (300 * worldScale));
    ctx.fillStyle = "rgba(0,0,0,.5)";
    ctx.beginPath(); ctx.ellipse(player.x, player.y, 26 * k * sh, 8 * k * sh, 0, 0, 7); ctx.fill();

    function drawFrame(frameIndex, alpha = 1, flip = mirror) {
      const f = sprite.data.frames[frameIndex];
      if (!f || alpha <= 0) return;

      // Knight frame 0 is the standing/front pose. Its atlas crop is 172 px
      // tall while the other turn poses are 140 px, making idle look oversized.
      // Normalize only that outlier to the same height and foot baseline as
      // the rest of the turn strip; action and movement frames stay untouched.
      const knightIdle = isKnight && frameIndex === 0;
      const frameScale = knightIdle ? 140 / f.h : 1;
      const drawWidth = f.w * frameScale;
      const drawHeight = f.h * frameScale;
      const anchorX = knightIdle ? f.ax * frameScale : f.ax;
      const anchorY = knightIdle ? 139 : f.ay;

      ctx.save();
      ctx.globalAlpha = (flash ? 0.45 : 1) * alpha;
      ctx.translate(player.x, player.y - player.z);
      ctx.scale((flip ? -1 : 1) * k, k);
      ctx.drawImage(sprite.img, f.x, f.y, f.w, f.h, -anchorX, -anchorY, drawWidth, drawHeight);
      ctx.restore();
    }

    function drawTurnPose() {
      if (!turnFrames.length) return;
      const lo = Math.max(0, Math.min(turnFrames.length - 1, lowerTurnFrame));
      const hi = Math.max(0, Math.min(turnFrames.length - 1, upperTurnFrame));
      // Crossfade adjacent atlas poses to remove the hard frame changes.
      drawFrame(turnFrames[lo], hi === lo ? 1 : 1 - turnBlend);
      if (hi !== lo) drawFrame(turnFrames[hi], turnBlend);
    }

    function drawCycle(name, fps, loop = true) {
      const frames = A[name];
      if (!frames?.length) { drawTurnPose(); return; }
      const tick = Math.floor(player.t * fps);
      const index = loop ? tick % frames.length : Math.min(frames.length - 1, tick);
      drawFrame(frames[index]);
    }

    function drawCrouchPose(frameIndex = 3) {
      const frames = A.crouch || [];
      if (!frames.length) { drawTurnPose(); return; }
      drawFrame(frames[Math.max(0, Math.min(frames.length - 1, frameIndex))]);
    }

    // Death, crouch, jump and slam take priority over locomotion. The turn
    // strip still supplies the correct rear-facing pose where no rear action
    // frames exist in the atlas.
    if (player.dying) {
      drawCycle("death", 12, false);
    } else if (player.slam && isBackFacing) {
      drawTurnPose();
    } else if (player.slam) {
      drawCrouchPose(3);
    } else if (player.atk > 0 && isBackFacing) {
      // There is no rear-facing attack row in either atlas; keep the true rear
      // view rather than showing a front-facing attack while moving away.
      drawTurnPose();
    } else if (player.atk > 0) {
      const frames = A.attack || [];
      if (frames.length) drawFrame(frames[Math.min(frames.length - 1, Math.floor((1 - player.atk / ATK_TIME) * frames.length))]);
      else drawTurnPose();
    } else if (player.crouching) {
      drawCrouchPose(3);
    } else if (player.z > 0 && isBackFacing) {
      drawTurnPose();
    } else if (player.z > 0) {
      drawCrouchPose(player.vz > 0 ? 1 : 3);
    } else if (player.turning || !player.moving) {
      drawTurnPose();
    } else if (isBackFacing) {
      drawCycle("walk8", 10);
    } else if (isSideFacing) {
      drawCycle("walk", 9);
    } else {
      drawCycle("run", 12);
    }
  }

  function drawSword() {
    if (!thrownSword) return;
    const blade = thrownSword;
    const angle = Math.atan2(blade.vy, blade.vx) + Math.PI / 2;
    ctx.save();
    ctx.lineCap = "round";
    ctx.shadowColor = "#9bdfff";
    ctx.shadowBlur = 18 * worldScale;
    ctx.strokeStyle = "rgba(155,223,255,0.65)";
    ctx.lineWidth = 5 * worldScale;
    ctx.beginPath();
    ctx.moveTo(blade.prevX, blade.prevY);
    ctx.lineTo(blade.x, blade.y);
    ctx.stroke();
    ctx.translate(blade.x, blade.y);
    ctx.rotate(angle);
    ctx.shadowColor = "#d6efff";
    ctx.shadowBlur = 18 * worldScale;
    ctx.fillStyle = "#dff5ff";
    ctx.beginPath();
    ctx.moveTo(0, -34 * worldScale);
    ctx.lineTo(4.5 * worldScale, 13 * worldScale);
    ctx.lineTo(0, 22 * worldScale);
    ctx.lineTo(-4.5 * worldScale, 13 * worldScale);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#6b7785";
    ctx.lineWidth = 1.4 * worldScale;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#b88a4d";
    ctx.fillRect(-10 * worldScale, 18 * worldScale, 20 * worldScale, 4 * worldScale);
    ctx.fillStyle = "#35241d";
    ctx.fillRect(-2.8 * worldScale, 20 * worldScale, 5.6 * worldScale, 18 * worldScale);
    ctx.fillStyle = "#c8a06a";
    ctx.beginPath(); ctx.arc(0, 40 * worldScale, 3.5 * worldScale, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawArenaWalls() {
    const wallBottom = horizon + 34 * worldScale;
    const wallGradient = ctx.createLinearGradient(0, 0, 0, wallBottom);
    wallGradient.addColorStop(0, "#080609");
    wallGradient.addColorStop(0.7, "#160a0e");
    wallGradient.addColorStop(1, "#241015");
    ctx.fillStyle = wallGradient;
    ctx.fillRect(0, 0, W, wallBottom);

    // Heavy, uneven masonry across the far wall.
    const brickH = 27 * worldScale, brickW = 92 * worldScale;
    ctx.lineWidth = 1 * worldScale;
    for (let row = 0, y = 0; y < wallBottom; row++, y += brickH) {
      const offset = row % 2 ? -brickW / 2 : 0;
      for (let x = offset; x < W; x += brickW) {
        const bx = x + 3 * worldScale, by = y + 3 * worldScale;
        ctx.fillStyle = row % 2 ? "rgba(44,23,27,0.28)" : "rgba(32,17,21,0.48)";
        ctx.fillRect(bx, by, brickW - 6 * worldScale, brickH - 6 * worldScale);
        ctx.strokeStyle = "rgba(111,70,72,0.15)";
        ctx.strokeRect(bx, by, brickW - 6 * worldScale, brickH - 6 * worldScale);
      }
    }

    // Dark stone buttresses frame the sealed passage at every viewport size.
    for (const x of [32 * worldScale, W - 50 * worldScale]) {
      ctx.fillStyle = "rgba(5,4,7,0.72)";
      ctx.fillRect(x, 0, 18 * worldScale, wallBottom);
      ctx.fillStyle = "rgba(92,43,50,0.18)";
      ctx.fillRect(x + 18 * worldScale, 0, 3 * worldScale, wallBottom);
    }
    ctx.fillStyle = "rgba(4,3,5,0.72)";
    ctx.fillRect(0, wallBottom - 8 * worldScale, W, 8 * worldScale);

  }

  function drawSideWalls() {
    // These stone walls sit on top of the floor layer and visually enclose the arena.
    ctx.fillStyle = "#120b0e";
    ctx.beginPath();
    ctx.moveTo(0, horizon + 22 * worldScale);
    ctx.lineTo(38 * worldScale, horizon + 22 * worldScale);
    ctx.lineTo(70 * worldScale, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(W, horizon + 22 * worldScale);
    ctx.lineTo(W - 38 * worldScale, horizon + 22 * worldScale);
    ctx.lineTo(W - 70 * worldScale, H);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(122,76,80,0.2)";
    ctx.lineWidth = 1.5 * worldScale;
    for (let i = 1; i <= 5; i++) {
      const y = horizon + 22 * worldScale + (H - horizon) * i / 6;
      const inset = 38 * worldScale + 32 * worldScale * i / 6;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(inset, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(W, y); ctx.lineTo(W - inset, y); ctx.stroke();
    }
  }

  function drawGate() {
    const gate = gatePosition();
    const x = gate.x, baseY = gate.y;
    const doorW = 108 * worldScale, doorH = 170 * worldScale;
    const opening = gateOpening;
    const pulse = 0.82 + Math.sin(player.t * 5) * 0.12;

    ctx.save();
    ctx.shadowColor = "#ff123f";
    ctx.shadowBlur = (gateOpen ? 28 : 9) * worldScale;
    ctx.beginPath();
    ctx.moveTo(x - doorW / 2, baseY);
    ctx.lineTo(x - doorW / 2, baseY - doorH * 0.72);
    ctx.quadraticCurveTo(x - doorW / 2, baseY - doorH, x, baseY - doorH);
    ctx.quadraticCurveTo(x + doorW / 2, baseY - doorH, x + doorW / 2, baseY - doorH * 0.72);
    ctx.lineTo(x + doorW / 2, baseY);
    ctx.closePath();
    ctx.fillStyle = "#16050b";
    ctx.fill();
    ctx.lineWidth = 4 * worldScale;
    ctx.strokeStyle = gateOpen
      ? "rgba(255,24,65," + (0.65 + opening * 0.35) + ")"
      : "rgba(154,18,43,0.65)";
    ctx.stroke();

    if (gateOpen) {
      ctx.globalAlpha = opening;
      ctx.shadowBlur = 22 * worldScale;
      ctx.shadowColor = "#f00038";
      ctx.fillStyle = "#020105";
      ctx.beginPath();
      ctx.ellipse(x, baseY - doorH * 0.49, doorW * 0.34, doorH * 0.43, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,18,56," + (0.45 + pulse * 0.45) + ")";
      ctx.lineWidth = 2.5 * worldScale;
      ctx.beginPath();
      ctx.ellipse(x, baseY - doorH * 0.49, doorW * (0.25 + pulse * 0.035), doorH * 0.35, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,70,95,0.7)";
      ctx.lineWidth = 1.2 * worldScale;
      ctx.beginPath();
      ctx.moveTo(x - doorW * 0.18, baseY - doorH * 0.18);
      ctx.quadraticCurveTo(x + Math.sin(player.t * 3) * doorW * 0.18, baseY - doorH * 0.55, x + doorW * 0.12, baseY - doorH * 0.82);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#390812";
      ctx.fillRect(x - doorW * 0.39, baseY - doorH * 0.83, doorW * 0.78, doorH * 0.8);
      ctx.strokeStyle = "rgba(255,30,58,0.36)";
      ctx.lineWidth = 2 * worldScale;
      ctx.beginPath();
      ctx.moveTo(x, baseY - doorH * 0.82);
      ctx.lineTo(x, baseY - doorH * 0.04);
      ctx.moveTo(x - doorW * 0.37, baseY - doorH * 0.44);
      ctx.lineTo(x + doorW * 0.37, baseY - doorH * 0.44);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "bold " + Math.max(10, 12 * worldScale) + "px sans-serif";
    ctx.fillStyle = gateOpen ? "#ff8397" : "#b85b6c";
    ctx.shadowColor = "#ff123f";
    ctx.shadowBlur = gateOpen ? 13 * worldScale : 3 * worldScale;
    ctx.fillText(gateOpen ? "GATE OPEN" : "SEALED", x, baseY - doorH - 12 * worldScale);
    if (gateOpen) {
      const near = Math.hypot(player.x - x, (player.y - baseY) * 1.6) < 150 * worldScale;
      ctx.font = "bold " + Math.max(11, 14 * worldScale) + "px sans-serif";
      ctx.fillStyle = "#fff0f2";
      ctx.fillText(near ? "WALK INTO THE VOID" : "ENTER TO DESCEND", x, baseY + 25 * worldScale);
    } else {
      ctx.font = Math.max(9, 10 * worldScale) + "px sans-serif";
      ctx.fillStyle = "rgba(238,227,209,0.7)";
      ctx.fillText("CLEAR THE WAVE", x, baseY + 18 * worldScale);
    }
    ctx.restore();
  }

  function draw() {
    // A sealed stone arena: enclosed masonry, no sun or open skyline.
    drawArenaWalls();
    const floorTop = horizon + 34 * worldScale;
    const g = ctx.createLinearGradient(0, floorTop, 0, H);
    g.addColorStop(0, "#170b0e"); g.addColorStop(1, "#241216");
    ctx.fillStyle = g; ctx.fillRect(0, floorTop, W, H - floorTop);
    ctx.strokeStyle = "rgba(170,117,118,0.055)";
    for (let i = -10; i <= 10; i++) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + i * 38 * worldScale, floorTop);
      ctx.lineTo(W / 2 + i * 138 * worldScale, H);
      ctx.stroke();
    }
    drawSideWalls();
    // The exit is fixed into the far masonry wall, not placed on the walkable floor.
    drawGate();
    // blood stains on the floor
    ctx.fillStyle = "rgba(142,11,22,.8)";
    for (const b of blood) if (b.stain) ctx.fillRect(b.x, b.y, 4, 2);

    const list = [{ e: player, c: cls.color, w: 34, h: player.crouching ? 34 : 54, f: player.inv > 0.6 }, ...enemies.map(e => ({ e, c: e.color, w: e.width, h: e.height }))];
    list.sort((a, b) => a.e.y - b.e.y);
    for (const o of list) (o.e === player && sprite) ? drawSprite(o.f) : drawEntity(o.e, o.c, o.w, o.h, o.f);
    // Keep the katana on top of actors so its outgoing and return paths remain visible.
    drawSword();
    // Expanding impact ring for the down slam.
    for (const wave of shockwaves) {
      const progress = 1 - wave.t / 0.38;
      ctx.strokeStyle = "rgba(238,227,209," + (1 - progress).toFixed(2) + ")";
      ctx.lineWidth = (6 * (1 - progress) + 1) * worldScale;
      ctx.beginPath();
      ctx.ellipse(wave.x, wave.y, wave.r * progress, wave.r * 0.52 * progress, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // flying blood
    ctx.fillStyle = "#c4121f";
    for (const b of blood) if (!b.stain) ctx.fillRect(b.x, b.y - b.z, 3, 3);
    if (player.swing > 0 && !sprite) {
      const attackAngle = Math.PI / 2 - player.facingAngle;
      const centerX = player.x + Math.cos(attackAngle) * 20;
      const centerY = player.y - player.z + Math.sin(attackAngle) * 20 - 28;
      ctx.strokeStyle = "#eee3d1"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(centerX, centerY, s.range * 0.6, attackAngle - 1, attackAngle + 1); ctx.stroke();
    }
    ctx.font = "800 " + (20 * worldScale) + "px serif"; ctx.fillStyle = "#eee3d1";
    for (const p of popups) ctx.fillText(p.text, p.x - 8 * worldScale, p.y);
    ctx.fillStyle = "#000"; ctx.fillRect(14 * worldScale, 14 * worldScale, 204 * worldScale, 16 * worldScale);
    ctx.fillStyle = cls.color; ctx.fillRect(16 * worldScale, 16 * worldScale, 200 * worldScale * Math.max(0, player.hp) / s.hp, 12 * worldScale);
    ctx.fillStyle = "#eee3d1";
    ctx.fillText(`${cls.kanji}  ${cls.name}   Kills: ${kills}`, 16 * worldScale, 52 * worldScale);
    ctx.font = "bold " + (15 * worldScale) + "px sans-serif";
    ctx.fillText("LEVEL " + level + "   WAVE " + levelKills + "/" + levelQuota, 16 * worldScale, 76 * worldScale);
    if (isSamurai) {
      ctx.font = "bold " + (13 * worldScale) + "px sans-serif";
      ctx.fillStyle = swordCooldown > 0 ? "#a99a95" : "#ff9aaa";
      ctx.fillText("1  KATANA  " + (swordCooldown > 0 ? swordCooldown.toFixed(1) + "s" : "READY"), 16 * worldScale, 98 * worldScale);
    }
    const slamY = isSamurai ? 122 : 98;
    ctx.font = "bold " + (13 * worldScale) + "px sans-serif";
    ctx.fillStyle = slamCooldown > 0 ? "#a99a95" : "#d9c8b7";
    ctx.fillText("DOWN SLAM  " + (slamCooldown > 0.05 ? slamCooldown.toFixed(1) + "s" : "READY"), 16 * worldScale, slamY * worldScale);

    if (transitionPhase) {
      const fade = transitionPhase === "out" ? 1 - transitionTimer / 0.5 : transitionTimer / 0.5;
      ctx.fillStyle = "rgba(0,0,0," + Math.max(0, Math.min(1, fade)) + ")";
      ctx.fillRect(0, 0, W, H);
      if (fade > 0.55) {
        ctx.fillStyle = "#ff294e";
        ctx.textAlign = "center";
        ctx.font = "bold " + (28 * worldScale) + "px serif";
        ctx.fillText(transitionPhase === "out" ? "DESCENDING..." : "LEVEL " + level, W / 2, H / 2);
        ctx.textAlign = "start";
      }
    }
  }

  function loop(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
    update(dt); draw();
    raf = requestAnimationFrame(loop);
  }

  return {
    start() {
      resizeCanvas();
      reset();
      window.addEventListener("resize", resizeCanvas);
      window.visualViewport?.addEventListener("resize", resizeCanvas);
      window.addEventListener("keydown", onDown); window.addEventListener("keyup", onUp);
      canvas.addEventListener("click", onClick);
      raf = requestAnimationFrame(loop);
    },
    stop() {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resizeCanvas);
      window.visualViewport?.removeEventListener("resize", resizeCanvas);
      window.removeEventListener("keydown", onDown); window.removeEventListener("keyup", onUp);
      canvas.removeEventListener("click", onClick);
      keys.clear();
    }
  };
}
