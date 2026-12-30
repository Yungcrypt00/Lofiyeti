"use strict";
/* Yeti Dash: endless runner for CLAY Hackathon III. Original code, official
   Lofi head sprite supplied by Cipher via yeti-image.js, code-drawn fallback. */

var LOGIC = {
  comboMultiplier: function (streak) {
    return Math.min(6, 1 + Math.floor(Math.max(0, streak) / 6));
  },
  speedForDistance: function (meters) {
    return Math.min(780, 340 + Math.max(0, meters) * 0.55);
  },
  scoreForPickup: function (type, multiplier) {
    var base = type === "coin" ? 25 : type === "snow" ? 10 : 0;
    return base * Math.max(1, multiplier || 1);
  },
  distanceScore: function (meters) { return Math.floor(Math.max(0, meters)) * 2; },
  obstacleForRoll: function (roll) {
    if (roll < 0.42) return "spikes";
    if (roll < 0.72) return "snowman";
    return "branch";
  },
  collides: function (a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  },
  sortScores: function (scores) {
    return scores.slice().sort(function (a, b) { return b.score - a.score; }).slice(0, 10);
  },
  shareText: function (score, meters, coins) {
    return "I ran " + Math.floor(meters) + "m in Yeti Dash, collected " + coins +
      " SUI coins and scored " + score + ". Think you can outrun the flurry? Play Yeti Dash, built for CLAY Hackathon III on Sui.";
  }
};
if (typeof module !== "undefined" && module.exports) { module.exports = LOGIC; }

if (typeof document !== "undefined") {
(function () {
  var W = 960, H = 540, GROUND = 462;
  var canvas = document.getElementById("game");
  var ctx = canvas.getContext("2d");
  var el = {};
  ["score","distance","coins","combo","hearts","best","overlay","panel-title","panel-text",
   "player-name","start-btn","share-btn","share-feedback","leaderboard","leaderboard-empty",
   "clear-scores","jump-btn","slide-btn","pause-btn","leaderboard-status"].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  var yetiImg = null, yetiReady = false;
  if (typeof window !== "undefined" && window.YETI_IMAGE) {
    yetiImg = new Image();
    yetiImg.onload = function () { yetiReady = true; };
    yetiImg.onerror = function () { yetiReady = false; };
    yetiImg.src = window.YETI_IMAGE;
    var mark = document.querySelector(".brand-mark");
    if (mark) {
      mark.innerHTML = "";
      var logo = document.createElement("img");
      logo.src = window.YETI_IMAGE; logo.alt = "Lofi the Yeti";
      logo.style.width = "100%"; logo.style.height = "100%"; logo.style.objectFit = "contain";
      mark.appendChild(logo);
    }
    var icon = document.querySelector('link[rel="icon"]');
    if (icon) icon.href = window.YETI_IMAGE;
  }

  var state = "ready"; // ready, playing, paused, over
  var player, obstacles, pickups, particles, popups, snowflakes;
  var distance, coins, streak, hearts, shield, invincible, shake, time, spawnIn, pickupIn, lastTs, raf;
  var best = Number(localStorage.getItem("yeti-dash-best") || 0);
  var savedName = localStorage.getItem("yeti-dash-name") || "";
  el["player-name"].value = savedName;
  el.best.textContent = best;

  function reset() {
    player = { x: 150, y: GROUND - 88, w: 66, h: 88, vy: 0, jumps: 0, sliding: false, slideUntil: 0, runPhase: 0 };
    obstacles = []; pickups = []; particles = []; popups = [];
    distance = 0; coins = 0; streak = 0; hearts = 3; shield = false;
    invincible = 0; shake = 0; time = 0; spawnIn = 1.1; pickupIn = 0.7;
    snowflakes = [];
    for (var i = 0; i < 90; i++) snowflakes.push({ x: Math.random()*W, y: Math.random()*H, r: 1+Math.random()*2.4, s: 18+Math.random()*42, drift: Math.random()*Math.PI*2 });
    updateHud();
  }
  function speed() { return LOGIC.speedForDistance(distance); }
  function score() {
    return LOGIC.distanceScore(distance) + (player ? player.pickupScore || 0 : 0);
  }
  function updateHud() {
    el.score.textContent = score();
    el.distance.textContent = Math.floor(distance) + "m";
    el.coins.textContent = coins;
    el.combo.textContent = "x" + LOGIC.comboMultiplier(streak);
    el.hearts.textContent = hearts + (shield ? " + shield" : "");
    el.best.textContent = Math.max(best, score());
  }

  function start() {
    if (window.YetiUsername && !window.YetiUsername.requireRegistered()) return;
    reset();
    player.pickupScore = 0;
    state = "playing";
    el.overlay.hidden = true;
    el["share-btn"].hidden = true;
    el["share-feedback"].textContent = "";
    var name = window.YetiLeaderboard
      ? window.YetiLeaderboard.sanitizeName(el["player-name"].value)
      : el["player-name"].value.trim();
    if (name) localStorage.setItem("yeti-dash-name", name);
    lastTs = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  }
  function gameOver() {
    state = "over";
    var finalScore = score();
    if (finalScore > best) { best = finalScore; localStorage.setItem("yeti-dash-best", String(best)); }
    var name = window.YetiLeaderboard
      ? window.YetiLeaderboard.sanitizeName(el["player-name"].value)
      : (el["player-name"].value.trim() || "Anonymous Yeti");
    el["player-name"].value = name;
    localStorage.setItem("yeti-dash-name", name);
    var ts = Date.now();
    var scores = loadScores();
    scores.push({ name: name, score: finalScore, meters: Math.floor(distance), coins: coins, ts: ts });
    localStorage.setItem("yeti-dash-scores", JSON.stringify(LOGIC.sortScores(scores)));
    renderLeaderboard();
    if (liveBoard) liveBoard.submit(name, finalScore, ts);
    if (window.YetiSui) window.YetiSui.setLastScore("dash", finalScore, name);
    el["panel-title"].textContent = "Run over, " + name + ".";
    el["panel-text"].textContent = "You ran " + Math.floor(distance) + "m, collected " + coins +
      " SUI coins and scored " + finalScore + ". Best score: " + best + ". Run it back and beat the mountain.";
    el["start-btn"].textContent = "Run again";
    el["share-btn"].hidden = false;
    el.overlay.hidden = false;
    updateHud();
  }
  function loadScores() {
    try { return JSON.parse(localStorage.getItem("yeti-dash-scores") || "[]"); }
    catch (e) { return []; }
  }
  var liveBoard = window.YetiLeaderboard ? window.YetiLeaderboard.create({
    game: "dash",
    boardEl: el.leaderboard,
    emptyEl: el["leaderboard-empty"],
    statusEl: el["leaderboard-status"],
    getLocalEntries: loadScores,
    formatExtra: function (entry) {
      return entry.meters || entry.coins
        ? "(" + (entry.meters || 0) + "m, " + (entry.coins || 0) + " coins)"
        : "";
    }
  }) : null;

  function renderLeaderboard() {
    if (liveBoard) {
      liveBoard.refreshLocal();
      return;
    }
    var scores = LOGIC.sortScores(loadScores());
    el.leaderboard.innerHTML = "";
    el["leaderboard-empty"].style.display = scores.length ? "none" : "";
    if (el["leaderboard-status"]) {
      el["leaderboard-status"].textContent = "Local leaderboard. Live scores are unavailable right now.";
    }
    scores.forEach(function (s) {
      var li = document.createElement("li");
      li.textContent = s.name + " ";
      var span = document.createElement("span");
      span.textContent = "(" + (s.meters || 0) + "m, " + (s.coins || 0) + " coins)";
      var pts = document.createElement("span");
      pts.className = "pts"; pts.textContent = s.score;
      li.appendChild(span); li.appendChild(pts);
      el.leaderboard.appendChild(li);
    });
  }

  function jump() {
    if (state === "ready" || state === "over") return;
    if (state === "paused") { togglePause(); return; }
    if (player.jumps < 2) {
      player.vy = player.jumps === 0 ? -860 : -760;
      player.jumps += 1;
      player.sliding = false;
      burst(player.x + 30, player.y + player.h, 8, "#dff3ff");
    }
  }
  function slide() {
    if (state !== "playing") return;
    if (player.y + player.h < GROUND - 2) {
      player.vy = Math.max(player.vy, 1250); // slam down fast
    }
    player.sliding = true;
    player.slideUntil = time + 0.62;
  }
  function togglePause() {
    if (state === "playing") {
      state = "paused";
      el["pause-btn"].textContent = "Resume";
      draw();
    } else if (state === "paused") {
      state = "playing";
      el["pause-btn"].textContent = "Pause";
      lastTs = performance.now();
      raf = requestAnimationFrame(loop);
    }
  }

  function spawnObstacle() {
    var type = LOGIC.obstacleForRoll(Math.random());
    if (type === "spikes") obstacles.push({ type: type, x: W + 40, y: GROUND - 46, w: 58, h: 46, hit: false });
    else if (type === "snowman") obstacles.push({ type: type, x: W + 40, y: GROUND - 92, w: 56, h: 92, hit: false });
    else obstacles.push({ type: type, x: W + 40, y: GROUND - 118, w: 96, h: 62, hit: false });
  }
  function spawnPickups() {
    var roll = Math.random();
    if (roll < 0.08 && !shield) {
      pickups.push({ type: "shield", x: W + 40, y: GROUND - 130, r: 17, taken: false });
      return;
    }
    var arc = Math.random() < 0.5;
    var n = 4 + Math.floor(Math.random() * 3);
    var type = Math.random() < 0.72 ? "coin" : "snow";
    for (var i = 0; i < n; i++) {
      var lift = arc ? Math.sin((i / (n - 1)) * Math.PI) * 120 : 0;
      pickups.push({ type: type, x: W + 40 + i * 52, y: GROUND - 78 - lift, r: type === "coin" ? 15 : 13, taken: false, phase: Math.random() * 6 });
    }
  }
  function burst(x, y, n, color) {
    for (var i = 0; i < n; i++) {
      particles.push({ x: x, y: y, vx: (Math.random()-0.5)*260, vy: (Math.random()-0.8)*260,
        life: 0.55, max: 0.55, color: color, r: 2 + Math.random()*3 });
    }
  }
  function popup(x, y, text, color) {
    popups.push({ x: x, y: y, text: text, color: color, life: 0.9 });
  }

  function hitObstacle(ob) {
    ob.hit = true;
    shake = 14;
    streak = 0;
    if (shield) {
      shield = false;
      invincible = 1.4;
      popup(player.x + 30, player.y - 14, "Shield saved you", "#6fe3ff");
      burst(player.x + 33, player.y + 40, 18, "#6fe3ff");
    } else {
      hearts -= 1;
      invincible = 1.4;
      popup(player.x + 30, player.y - 14, "-1 heart", "#ff5a6e");
      burst(player.x + 33, player.y + 40, 18, "#ff8fa0");
      if (hearts <= 0) { updateHud(); gameOver(); return; }
    }
    updateHud();
  }

  function update(dt) {
    time += dt;
    var spd = speed();
    distance += (spd * dt) / 22;
    if (invincible > 0) invincible -= dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 42);

    // player physics
    player.vy += 2350 * dt;
    player.y += player.vy * dt;
    var targetH = player.sliding && time < player.slideUntil ? 46 : 88;
    if (time >= player.slideUntil) player.sliding = false;
    if (player.y + targetH >= GROUND) {
      if (player.y + player.h < GROUND - 4 && player.vy > 500) burst(player.x + 30, GROUND, 10, "#ffffff");
      player.y = GROUND - targetH;
      player.vy = 0;
      player.jumps = 0;
    }
    player.h = targetH;
    player.runPhase += dt * (spd / 34);

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawnObstacle();
      spawnIn = (620 + Math.random() * 520) / spd;
    }
    pickupIn -= dt;
    if (pickupIn <= 0) {
      spawnPickups();
      pickupIn = (900 + Math.random() * 900) / spd;
    }

    var pBox = { x: player.x + 10, y: player.y + 8, w: player.w - 20, h: player.h - 10 };
    obstacles.forEach(function (ob) {
      ob.x -= spd * dt;
      var inset = ob.type === "branch" ? 8 : 10;
      var oBox = { x: ob.x + inset, y: ob.y + 6, w: ob.w - inset * 2, h: ob.h - 6 };
      if (!ob.hit && invincible <= 0 && LOGIC.collides(pBox, oBox)) hitObstacle(ob);
    });
    obstacles = obstacles.filter(function (ob) { return ob.x + ob.w > -60; });

    pickups.forEach(function (p) {
      p.x -= spd * dt;
      if (!p.taken) {
        var dx = (player.x + 33) - p.x, dy = (player.y + player.h / 2) - p.y;
        if (dx * dx + dy * dy < (p.r + 42) * (p.r + 42)) {
          p.taken = true;
          if (p.type === "shield") {
            shield = true;
            popup(p.x, p.y - 24, "Shield up", "#6fe3ff");
            burst(p.x, p.y, 16, "#6fe3ff");
          } else {
            streak += 1;
            if (p.type === "coin") coins += 1;
            var gained = LOGIC.scoreForPickup(p.type, LOGIC.comboMultiplier(streak));
            player.pickupScore = (player.pickupScore || 0) + gained;
            popup(p.x, p.y - 22, "+" + gained, p.type === "coin" ? "#ffd166" : "#ffffff");
            burst(p.x, p.y, 10, p.type === "coin" ? "#ffd166" : "#dff3ff");
          }
          updateHud();
        }
      }
    });
    pickups = pickups.filter(function (p) { return !p.taken && p.x > -50; });

    particles.forEach(function (p) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; p.life -= dt;
    });
    particles = particles.filter(function (p) { return p.life > 0; });
    popups.forEach(function (p) { p.y -= 46 * dt; p.life -= dt; });
    popups = popups.filter(function (p) { return p.life > 0; });
    snowflakes.forEach(function (f) {
      f.y += f.s * dt; f.x -= (spd * 0.22 + Math.sin(time * 2 + f.drift) * 18) * dt;
      if (f.y > H + 6) { f.y = -6; f.x = Math.random() * W; }
      if (f.x < -6) { f.x = W + 6; f.y = Math.random() * H; }
    });
    if (Math.floor(distance) % 1 === 0) updateHud();
  }

  function drawMountains(offset, baseY, amp, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    var step = 160;
    var start = -((offset % step) + step);
    for (var x = start; x < W + step; x += step) {
      var peak = baseY - amp - ((Math.floor((x + offset) / step) % 3) * 26);
      ctx.lineTo(x + step / 2, peak);
      ctx.lineTo(x + step, baseY);
    }
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    // snow caps
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    for (var x2 = start; x2 < W + step; x2 += step) {
      var peak2 = baseY - amp - ((Math.floor((x2 + offset) / step) % 3) * 26);
      ctx.beginPath();
      ctx.moveTo(x2 + step / 2 - 20, peak2 + 30);
      ctx.lineTo(x2 + step / 2, peak2);
      ctx.lineTo(x2 + step / 2 + 20, peak2 + 30);
      ctx.lineTo(x2 + step / 2 + 7, peak2 + 22);
      ctx.lineTo(x2 + step / 2, peak2 + 30);
      ctx.lineTo(x2 + step / 2 - 7, peak2 + 22);
      ctx.closePath(); ctx.fill();
    }
  }
  function drawPine(x, y, s) {
    ctx.fillStyle = "#5b3a29";
    ctx.fillRect(x - 4 * s, y - 18 * s, 8 * s, 18 * s);
    ctx.fillStyle = "#14532d";
    for (var i = 0; i < 3; i++) {
      var w = (44 - i * 10) * s, top = y - (86 - i * 22) * s;
      ctx.beginPath();
      ctx.moveTo(x - w / 2, top + 40 * s);
      ctx.lineTo(x, top);
      ctx.lineTo(x + w / 2, top + 40 * s);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath(); ctx.arc(x, y - 86 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
  }
  function drawBackground() {
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#0d2c5c"); grad.addColorStop(0.55, "#16457f"); grad.addColorStop(1, "#1d5b9e");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    // moon
    ctx.fillStyle = "#f6fbff";
    ctx.beginPath(); ctx.arc(842, 82, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(180,215,245,0.5)";
    ctx.beginPath(); ctx.arc(830, 72, 7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(856, 94, 5, 0, Math.PI * 2); ctx.fill();
    var scroll = distance * 22;
    drawMountains(scroll * 0.18, GROUND, 190, "#123a6e");
    drawMountains(scroll * 0.42, GROUND, 120, "#174a86");
    // pines layer
    var pineStep = 210, pineOff = scroll * 0.75;
    var start = -((pineOff % pineStep) + pineStep);
    for (var x = start; x < W + pineStep; x += pineStep) {
      var idx = Math.floor((x + pineOff) / pineStep);
      drawPine(x + 70 + (idx % 3) * 26, GROUND + 2, 0.85 + (idx % 4) * 0.14);
    }
    // ground
    var g = ctx.createLinearGradient(0, GROUND, 0, H);
    g.addColorStop(0, "#ffffff"); g.addColorStop(0.25, "#dcefff"); g.addColorStop(1, "#a9d2f2");
    ctx.fillStyle = g; ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = "rgba(77,162,255,0.35)";
    var dashOff = scroll % 90;
    for (var dx = -dashOff; dx < W; dx += 90) ctx.fillRect(dx, GROUND + 34, 44, 6);
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.fillRect(0, GROUND, W, 5);
  }
  function drawObstacle(ob) {
    if (ob.type === "spikes") {
      for (var i = 0; i < 3; i++) {
        var x = ob.x + i * 20;
        var grad = ctx.createLinearGradient(x, ob.y, x, GROUND);
        grad.addColorStop(0, "#eaf7ff"); grad.addColorStop(1, "#7fc4f5");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(x, GROUND); ctx.lineTo(x + 10, ob.y + (i === 1 ? -8 : 6)); ctx.lineTo(x + 20, GROUND);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "rgba(37,99,235,0.55)"; ctx.stroke();
      }
    } else if (ob.type === "snowman") {
      var cx = ob.x + 28;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(cx, GROUND - 26, 27, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, GROUND - 66, 19, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#123a6e";
      ctx.fillRect(cx - 16, GROUND - 92, 32, 7);
      ctx.fillRect(cx - 11, GROUND - 108, 22, 18);
      ctx.fillStyle = "#0b1e3a";
      ctx.beginPath(); ctx.arc(cx - 6, GROUND - 70, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 6, GROUND - 70, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ff8c42";
      ctx.beginPath(); ctx.moveTo(cx, GROUND - 64); ctx.lineTo(cx + 20, GROUND - 60); ctx.lineTo(cx, GROUND - 58); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#5b3a29"; ctx.lineWidth = 4; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(cx - 22, GROUND - 44); ctx.lineTo(cx - 42, GROUND - 62); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + 22, GROUND - 44); ctx.lineTo(cx + 40, GROUND - 30); ctx.stroke();
      ctx.fillStyle = "#ff5a6e"; ctx.fillRect(cx - 14, GROUND - 52, 28, 8);
    } else {
      // low branch to slide under, hanging from top right of its box
      ctx.strokeStyle = "#4a2f22"; ctx.lineWidth = 13; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(ob.x + ob.w + 26, ob.y - 26); ctx.lineTo(ob.x + 8, ob.y + 26); ctx.stroke();
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(ob.x + 58, ob.y + 8); ctx.lineTo(ob.x + 40, ob.y + 42); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ob.x + 30, ob.y + 20); ctx.lineTo(ob.x + 12, ob.y + 48); ctx.stroke();
      ctx.fillStyle = "#14532d";
      for (var i = 0; i < 7; i++) {
        var lx = ob.x + 6 + i * 14, ly = ob.y + 34 - i * 4;
        ctx.beginPath(); ctx.ellipse(lx, ly, 17, 10, -0.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      for (var j = 0; j < 5; j++) {
        ctx.beginPath(); ctx.ellipse(ob.x + 14 + j * 18, ob.y + 22 - j * 4, 12, 5, -0.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.font = "700 13px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("SLIDE", ob.x + ob.w / 2, ob.y - 34);
    }
  }
  function drawPickup(p) {
    var bob = Math.sin(time * 5 + (p.phase || 0)) * 4;
    var y = p.y + bob;
    if (p.type === "coin") {
      var squeeze = Math.abs(Math.cos(time * 4 + (p.phase || 0))) * 0.55 + 0.45;
      ctx.save(); ctx.translate(p.x, y); ctx.scale(squeeze, 1);
      var grad = ctx.createRadialGradient(-5, -6, 3, 0, 0, p.r + 4);
      grad.addColorStop(0, "#fff3c4"); grad.addColorStop(0.6, "#ffd166"); grad.addColorStop(1, "#e8a020");
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#b97a10"; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = "#8a5a08"; ctx.font = "800 15px system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("S", 0, 1);
      ctx.restore();
    } else if (p.type === "snow") {
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3; ctx.lineCap = "round";
      ctx.save(); ctx.translate(p.x, y); ctx.rotate(time * 1.6 + (p.phase || 0));
      for (var i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -p.r); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -p.r * 0.62); ctx.lineTo(-5, -p.r * 0.85); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -p.r * 0.62); ctx.lineTo(5, -p.r * 0.85); ctx.stroke();
      }
      ctx.restore();
    } else {
      ctx.save(); ctx.translate(p.x, y);
      ctx.fillStyle = "rgba(111,227,255,0.25)";
      ctx.beginPath(); ctx.arc(0, 0, p.r + 8 + Math.sin(time * 6) * 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#4da2ff";
      ctx.beginPath();
      ctx.moveTo(0, -p.r); ctx.lineTo(p.r * 0.85, -p.r * 0.55); ctx.lineTo(p.r * 0.85, p.r * 0.15);
      ctx.quadraticCurveTo(p.r * 0.85, p.r * 0.8, 0, p.r);
      ctx.quadraticCurveTo(-p.r * 0.85, p.r * 0.8, -p.r * 0.85, p.r * 0.15);
      ctx.lineTo(-p.r * 0.85, -p.r * 0.55); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ffffff"; ctx.font = "800 15px system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("S", 0, 0);
      ctx.restore();
    }
  }
  function drawYetiFallback(cx, cy, w, h, sliding) {
    ctx.save(); ctx.translate(cx, cy);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#2b6cb0";
    ctx.beginPath(); ctx.ellipse(0, -h * 0.14, w * 0.34, h * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(-w * 0.14, -h * 0.16, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w * 0.14, -h * 0.16, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#0b1e3a";
    ctx.beginPath(); ctx.arc(-w * 0.14 + 2, -h * 0.16, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w * 0.14 + 2, -h * 0.16, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#0b1e3a"; ctx.lineWidth = 3; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(2, h * 0.08, w * 0.16, 0.15 * Math.PI, 0.75 * Math.PI); ctx.stroke();
    ctx.restore();
  }
  function drawPlayer() {
    var grounded = player.y + player.h >= GROUND - 2;
    // shadow
    var airH = Math.max(0, GROUND - (player.y + player.h));
    var shScale = Math.max(0.35, 1 - airH / 340);
    ctx.fillStyle = "rgba(11,40,80,0.28)";
    ctx.beginPath();
    ctx.ellipse(player.x + 33, GROUND + 12, 38 * shScale, 8 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();
    if (invincible > 0 && Math.floor(time * 14) % 2 === 0 && state === "playing") ctx.globalAlpha = 0.45;

    var sliding = player.sliding;
    var bob = grounded && !sliding ? Math.abs(Math.sin(player.runPhase)) * -6 : 0;
    var tilt = sliding ? -0.32 : (grounded ? Math.sin(player.runPhase) * 0.05 : Math.max(-0.22, Math.min(0.3, player.vy / 2600)));
    var squashX = sliding ? 1.22 : 1, squashY = sliding ? 0.68 : 1;
    var w = 92 * squashX, h = 92 * squashY;
    var cx = player.x + 33, cy = player.y + player.h - h / 2 + bob + 4;

    // running feet
    ctx.fillStyle = "#2b6cb0";
    var f1 = grounded && !sliding ? Math.sin(player.runPhase) * 20 : 12;
    var f2 = grounded && !sliding ? Math.sin(player.runPhase + Math.PI) * 20 : -10;
    ctx.beginPath(); ctx.ellipse(cx + f1, GROUND - 4 + (grounded ? Math.max(0, Math.cos(player.runPhase)) * -7 : 8), 15, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + f2, GROUND - 4 + (grounded ? Math.max(0, -Math.cos(player.runPhase)) * -7 : 16), 15, 8, 0, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    if (yetiReady && yetiImg) {
      ctx.drawImage(yetiImg, -w / 2, -h / 2, w, h);
    } else {
      drawYetiFallback(0, 0, w, h, sliding);
    }
    ctx.restore();

    if (shield) {
      ctx.strokeStyle = "rgba(111,227,255,0.9)"; ctx.lineWidth = 3;
      ctx.fillStyle = "rgba(111,227,255,0.14)";
      ctx.beginPath(); ctx.arc(cx, cy, 58 + Math.sin(time * 6) * 3, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    drawBackground();
    pickups.forEach(drawPickup);
    obstacles.forEach(drawObstacle);
    drawPlayer();
    particles.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    snowflakes.forEach(function (f) {
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    });
    popups.forEach(function (p) {
      ctx.globalAlpha = Math.min(1, p.life * 1.6);
      ctx.fillStyle = p.color;
      ctx.font = "800 19px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(p.text, p.x, p.y);
    });
    ctx.globalAlpha = 1;
    if (state === "paused") {
      ctx.fillStyle = "rgba(4,14,30,0.55)"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#ffffff"; ctx.font = "800 44px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("Paused", W / 2, H / 2);
      ctx.font = "600 18px system-ui, sans-serif"; ctx.fillStyle = "#a9c3e2";
      ctx.fillText("Press P or tap Resume to keep running", W / 2, H / 2 + 38);
    }
    ctx.restore();
  }
  function loop(ts) {
    if (state !== "playing") return;
    var dt = Math.min(0.033, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    update(dt);
    draw();
    if (state === "playing") raf = requestAnimationFrame(loop);
  }

  // input
  document.addEventListener("keydown", function (e) {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (e.key === " " || e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
      e.preventDefault();
      if (state === "ready" || state === "over") start(); else jump();
    } else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") {
      e.preventDefault(); slide();
    } else if (e.key === "p" || e.key === "P" || e.key === "Escape") {
      togglePause();
    } else if (e.key === "Enter" && state !== "playing") {
      start();
    }
  });
  var touchStartY = null, touchStartT = 0;
  canvas.addEventListener("touchstart", function (e) {
    touchStartY = e.touches[0].clientY; touchStartT = performance.now();
  }, { passive: true });
  canvas.addEventListener("touchend", function (e) {
    if (touchStartY === null) return;
    var dy = e.changedTouches[0].clientY - touchStartY;
    touchStartY = null;
    if (state !== "playing") return;
    if (dy > 42) slide(); else jump();
  }, { passive: true });
  canvas.addEventListener("mousedown", function () {
    if (state === "playing") jump();
  });
  function bindHold(btn, fn) {
    btn.addEventListener("touchstart", function (e) { e.preventDefault(); fn(); }, { passive: false });
    btn.addEventListener("mousedown", function (e) { e.preventDefault(); fn(); });
  }
  bindHold(el["jump-btn"], function () { if (state === "playing" || state === "paused") jump(); });
  bindHold(el["slide-btn"], slide);
  bindHold(el["pause-btn"], togglePause);

  el["start-btn"].addEventListener("click", start);
  el["clear-scores"].addEventListener("click", function () {
    localStorage.removeItem("yeti-dash-scores");
    renderLeaderboard();
  });
  el["share-btn"].addEventListener("click", function () {
    var text = LOGIC.shareText(score(), distance, coins);
    function done() { el["share-feedback"].textContent = "Score copied. Paste it anywhere to challenge friends."; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  });
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  }

  reset();
  player.pickupScore = 0;
  renderLeaderboard();
  draw();
})();
}
