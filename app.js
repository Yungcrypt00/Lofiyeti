"use strict";

/* Yeti Flurry: canvas arcade mini-game for CLAY Hackathon III.
   Catch SUI drops and snowflakes, dodge FUD bombs and red candles. */

/* ---------- Pure game logic (unit testable in Node) ---------- */

var CONFIG = {
  startLives: 3,
  suiPoints: 10,
  snowPoints: 5,
  comboEvery: 5,      // catches per multiplier step
  maxMultiplier: 8,
  baseFallSpeed: 150, // px per second
  maxFallSpeed: 460,
  baseSpawnMs: 850,
  minSpawnMs: 340,
  hazardChance: 0.24, // share of spawns that are hazards
  snowChance: 0.30    // share of non-hazard spawns that are snowflakes
};

function multiplierForStreak(streak) {
  var m = 1 + Math.floor(Math.max(0, streak) / CONFIG.comboEvery);
  return Math.min(CONFIG.maxMultiplier, m);
}

function pointsForCatch(type, streak) {
  var base = type === "snow" ? CONFIG.snowPoints : CONFIG.suiPoints;
  return base * multiplierForStreak(streak);
}

function fallSpeedForScore(score) {
  return Math.min(CONFIG.maxFallSpeed, CONFIG.baseFallSpeed + score * 0.55);
}

function spawnIntervalForScore(score) {
  return Math.max(CONFIG.minSpawnMs, CONFIG.baseSpawnMs - score * 0.9);
}

function pickSpawnType(rand) {
  if (rand < CONFIG.hazardChance) {
    return rand < CONFIG.hazardChance / 2 ? "bomb" : "candle";
  }
  var rest = (rand - CONFIG.hazardChance) / (1 - CONFIG.hazardChance);
  return rest < CONFIG.snowChance ? "snow" : "sui";
}

function isHazard(type) {
  return type === "bomb" || type === "candle";
}

/* Circle vs catcher basket collision. Item falls to basketY band. */
function catchesItem(item, yeti) {
  var basketTop = yeti.y - yeti.h * 0.18;
  var basketBottom = yeti.y + yeti.h * 0.22;
  var halfW = yeti.w * 0.42;
  return (
    item.y + item.r >= basketTop &&
    item.y - item.r <= basketBottom &&
    Math.abs(item.x - yeti.x) <= halfW + item.r * 0.6
  );
}

function sortLeaderboard(entries) {
  return entries.slice().sort(function (a, b) {
    return b.score - a.score || a.date - b.date;
  }).slice(0, 10);
}

function shareText(name, score, bestCombo) {
  return "I scored " + score + " in Yeti Flurry, the CLAY Hackathon III mini-game on Sui. Best combo x" +
    bestCombo + ". Can you beat " + (name || "me") + "? Catch the flurry, dodge the FUD.";
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CONFIG: CONFIG,
    multiplierForStreak: multiplierForStreak,
    pointsForCatch: pointsForCatch,
    fallSpeedForScore: fallSpeedForScore,
    spawnIntervalForScore: spawnIntervalForScore,
    pickSpawnType: pickSpawnType,
    isHazard: isHazard,
    catchesItem: catchesItem,
    sortLeaderboard: sortLeaderboard,
    shareText: shareText
  };
}

/* ---------- Browser game ---------- */

if (typeof document !== "undefined") {
  (function () {
    var canvas = document.getElementById("game");
    var ctx = canvas.getContext("2d");
    var W = canvas.width;
    var H = canvas.height;

    var scoreEl = document.getElementById("score");
    var comboEl = document.getElementById("combo");
    var livesEl = document.getElementById("lives");
    var bestEl = document.getElementById("best");
    var overlay = document.getElementById("overlay");
    var panelTitle = document.getElementById("panel-title");
    var panelText = document.getElementById("panel-text");
    var startBtn = document.getElementById("start-btn");
    var shareBtn = document.getElementById("share-btn");
    var shareFeedback = document.getElementById("share-feedback");
    var nameInput = document.getElementById("player-name");
    var boardEl = document.getElementById("leaderboard");
    var boardEmpty = document.getElementById("leaderboard-empty");
    var boardStatus = document.getElementById("leaderboard-status");

    var LS_BOARD = "yeti-flurry-leaderboard";
    var LS_NAME = "yeti-flurry-name";
    var LS_BEST = "yeti-flurry-best";

    var state = "menu"; // menu | playing | paused | over
    var score = 0;
    var lives = CONFIG.startLives;
    var streak = 0;
    var bestCombo = 1;
    var items = [];
    var particles = [];
    var floaters = [];
    var snowBg = [];
    var spawnTimer = 0;
    var lastTs = 0;
    var shake = 0;
    var flashRed = 0;
    var keys = {};
    var pointerX = null;

    var yeti = { x: W / 2, y: H - 92, w: 104, h: 104, vx: 0, tilt: 0, blink: 0 };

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

    var best = Number(localStorage.getItem(LS_BEST) || 0);
    bestEl.textContent = String(best);
    nameInput.value = localStorage.getItem(LS_NAME) || "";

    for (var i = 0; i < 90; i++) {
      snowBg.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2.6,
        s: 18 + Math.random() * 42,
        drift: Math.random() * Math.PI * 2
      });
    }

    function loadBoard() {
      try {
        var raw = JSON.parse(localStorage.getItem(LS_BOARD) || "[]");
        return Array.isArray(raw) ? raw : [];
      } catch (e) { return []; }
    }

    var liveBoard = window.YetiLeaderboard ? window.YetiLeaderboard.create({
      game: "flurry",
      boardEl: boardEl,
      emptyEl: boardEmpty,
      statusEl: boardStatus,
      getLocalEntries: loadBoard
    }) : null;

    function renderBoard() {
      if (liveBoard) {
        liveBoard.refreshLocal();
        return;
      }
      var board = sortLeaderboard(loadBoard());
      boardEl.innerHTML = "";
      boardEmpty.style.display = board.length ? "none" : "block";
      if (boardStatus) boardStatus.textContent = "Local leaderboard. Live scores are unavailable right now.";
      board.forEach(function (entry) {
        var li = document.createElement("li");
        var name = document.createElement("span");
        name.textContent = entry.name + " ";
        var pts = document.createElement("span");
        pts.className = "pts";
        pts.textContent = entry.score + " pts";
        li.appendChild(name);
        li.appendChild(pts);
        boardEl.appendChild(li);
      });
    }

    function saveScore() {
      var name = window.YetiLeaderboard
        ? window.YetiLeaderboard.sanitizeName(nameInput.value)
        : ((nameInput.value || "").trim() || "Anonymous Yeti");
      nameInput.value = name;
      localStorage.setItem(LS_NAME, name);
      var ts = Date.now();
      var board = loadBoard();
      board.push({ name: name, score: score, combo: bestCombo, date: ts, ts: ts });
      localStorage.setItem(LS_BOARD, JSON.stringify(sortLeaderboard(board)));
      if (liveBoard) liveBoard.submit(name, score, ts);
      if (score > best) {
        best = score;
        localStorage.setItem(LS_BEST, String(best));
        bestEl.textContent = String(best);
      }
      renderBoard();
    }

    function updateHud() {
      scoreEl.textContent = String(score);
      comboEl.textContent = "x" + multiplierForStreak(streak);
      livesEl.textContent = lives > 0 ? "♥".repeat(lives) : "0";
    }

    function resetGame() {
      score = 0;
      lives = CONFIG.startLives;
      streak = 0;
      bestCombo = 1;
      items = [];
      particles = [];
      floaters = [];
      spawnTimer = 350;
      shake = 0;
      flashRed = 0;
      yeti.x = W / 2;
      yeti.vx = 0;
      updateHud();
    }

    function startGame() {
      if (window.YetiUsername && !window.YetiUsername.requireRegistered()) return;
      resetGame();
      state = "playing";
      overlay.hidden = true;
      shareBtn.hidden = true;
      shareFeedback.textContent = "";
      canvas.focus && canvas.focus();
    }

    function gameOver() {
      state = "over";
      saveScore();
      if (window.YetiSui) window.YetiSui.setLastScore("flurry", score, nameInput.value);
      panelTitle.textContent = "The flurry wins this time";
      panelText.textContent = "Final score " + score + " with a best combo of x" + bestCombo +
        ". Your score is on the leaderboard. Run it back and beat it.";
      startBtn.textContent = "Play again";
      shareBtn.hidden = false;
      overlay.hidden = false;
    }

    function spawnItem() {
      var type = pickSpawnType(Math.random());
      var r = type === "snow" ? 15 : type === "candle" ? 17 : 18;
      items.push({
        type: type,
        x: 34 + Math.random() * (W - 68),
        y: -30,
        r: r,
        vy: fallSpeedForScore(score) * (0.85 + Math.random() * 0.4),
        spin: Math.random() * Math.PI * 2,
        spinV: (Math.random() - 0.5) * 2.4,
        wobble: Math.random() * Math.PI * 2
      });
    }

    function burst(x, y, color, n) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2;
        var sp = 60 + Math.random() * 190;
        particles.push({
          x: x, y: y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 70,
          life: 0.55 + Math.random() * 0.4,
          age: 0,
          r: 2 + Math.random() * 3.5,
          color: color
        });
      }
    }

    function floater(x, y, text, color) {
      floaters.push({ x: x, y: y, text: text, color: color, age: 0 });
    }

    function onCatch(item) {
      if (isHazard(item.type)) {
        lives -= 1;
        streak = 0;
        shake = 14;
        flashRed = 0.35;
        burst(item.x, item.y, "#ff5a6e", 26);
        floater(item.x, item.y - 24, item.type === "bomb" ? "FUD hit" : "Red candle", "#ff8fa0");
        updateHud();
        if (lives <= 0) gameOver();
        return;
      }
      streak += 1;
      var mult = multiplierForStreak(streak);
      if (mult > bestCombo) bestCombo = mult;
      var pts = pointsForCatch(item.type, streak);
      score += pts;
      burst(item.x, item.y, item.type === "snow" ? "#ffffff" : "#6fe3ff", 16);
      floater(item.x, item.y - 24, "+" + pts + (mult > 1 ? "  x" + mult : ""), "#bfe6ff");
      updateHud();
    }

    function onMiss(item) {
      if (item.type === "sui" && streak > 0) {
        streak = 0;
        floater(item.x, H - 46, "Combo lost", "#ffd166");
        updateHud();
      }
    }

    function update(dt) {
      // Background snow always drifts.
      snowBg.forEach(function (f) {
        f.y += f.s * dt;
        f.drift += dt * 1.4;
        f.x += Math.sin(f.drift) * 14 * dt;
        if (f.y > H + 6) { f.y = -6; f.x = Math.random() * W; }
      });

      particles = particles.filter(function (p) {
        p.age += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 420 * dt;
        return p.age < p.life;
      });
      floaters = floaters.filter(function (f) {
        f.age += dt;
        f.y -= 46 * dt;
        return f.age < 0.95;
      });
      if (shake > 0) shake = Math.max(0, shake - dt * 42);
      if (flashRed > 0) flashRed = Math.max(0, flashRed - dt);
      yeti.blink += dt;

      if (state !== "playing") return;

      // Movement: keyboard velocity, pointer target.
      var accel = 2600;
      var maxSpeed = 620;
      if (keys.left) yeti.vx -= accel * dt;
      if (keys.right) yeti.vx += accel * dt;
      if (!keys.left && !keys.right) yeti.vx *= Math.pow(0.0001, dt); // fast damp
      if (pointerX !== null) {
        var dx = pointerX - yeti.x;
        yeti.vx = Math.max(-maxSpeed * 1.6, Math.min(maxSpeed * 1.6, dx * 14));
      }
      yeti.vx = Math.max(-maxSpeed * 1.6, Math.min(maxSpeed * 1.6, yeti.vx));
      yeti.x += yeti.vx * dt;
      yeti.x = Math.max(52, Math.min(W - 52, yeti.x));
      yeti.tilt += ((yeti.vx / 900) - yeti.tilt) * Math.min(1, dt * 10);

      spawnTimer -= dt * 1000;
      if (spawnTimer <= 0) {
        spawnItem();
        spawnTimer = spawnIntervalForScore(score) * (0.75 + Math.random() * 0.5);
      }

      var speedScale = 1 + score / 1400;
      items = items.filter(function (item) {
        item.y += item.vy * speedScale * dt;
        item.spin += item.spinV * dt;
        item.wobble += dt * 3;
        item.x += Math.sin(item.wobble) * 12 * dt;
        if (catchesItem(item, yeti)) {
          onCatch(item);
          return false;
        }
        if (item.y - item.r > H - 18) {
          onMiss(item);
          burst(item.x, H - 22, "rgba(190,225,255,0.8)", 6);
          return false;
        }
        return true;
      });
    }

    /* ----- Drawing ----- */

    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function drawBackground() {
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#16407c");
      g.addColorStop(0.55, "#0c2750");
      g.addColorStop(1, "#081a38");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // Moon
      ctx.save();
      ctx.fillStyle = "#eaf6ff";
      ctx.shadowColor = "rgba(190,230,255,0.9)";
      ctx.shadowBlur = 42;
      ctx.beginPath(); ctx.arc(W - 118, 86, 38, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = "rgba(160,200,235,0.5)";
      ctx.beginPath(); ctx.arc(W - 132, 74, 7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(W - 104, 98, 5, 0, Math.PI * 2); ctx.fill();

      // Mountains
      ctx.fillStyle = "#0e2c58";
      ctx.beginPath();
      ctx.moveTo(0, H - 120);
      ctx.lineTo(150, H - 300); ctx.lineTo(300, H - 150);
      ctx.lineTo(470, H - 340); ctx.lineTo(640, H - 160);
      ctx.lineTo(790, H - 290); ctx.lineTo(W, H - 140);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      // Snow caps
      ctx.fillStyle = "rgba(240,250,255,0.92)";
      [[150, H - 300], [470, H - 340], [790, H - 290]].forEach(function (peak) {
        ctx.beginPath();
        ctx.moveTo(peak[0] - 34, peak[1] + 46);
        ctx.lineTo(peak[0], peak[1]);
        ctx.lineTo(peak[0] + 34, peak[1] + 46);
        ctx.lineTo(peak[0] + 12, peak[1] + 34);
        ctx.lineTo(peak[0], peak[1] + 46);
        ctx.lineTo(peak[0] - 14, peak[1] + 32);
        ctx.closePath(); ctx.fill();
      });

      // Pine trees
      ctx.fillStyle = "#0a3d33";
      [40, 96, W - 70, W - 130].forEach(function (tx, idx) {
        var th = 74 + (idx % 2) * 26;
        for (var t = 0; t < 3; t++) {
          var tw = 44 - t * 11;
          var ty = H - 34 - t * (th / 3);
          ctx.beginPath();
          ctx.moveTo(tx - tw / 2, ty);
          ctx.lineTo(tx, ty - th / 2.4);
          ctx.lineTo(tx + tw / 2, ty);
          ctx.closePath(); ctx.fill();
        }
      });

      // Ground snow
      var gg = ctx.createLinearGradient(0, H - 52, 0, H);
      gg.addColorStop(0, "#f4fbff");
      gg.addColorStop(1, "#c9e4f7");
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.moveTo(0, H - 38);
      ctx.quadraticCurveTo(W * 0.25, H - 58, W * 0.5, H - 42);
      ctx.quadraticCurveTo(W * 0.75, H - 26, W, H - 44);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();

      // Falling background snow
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      snowBg.forEach(function (f) {
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      });
    }

    function drawYeti() {
      ctx.save();
      ctx.translate(yeti.x, yeti.y);
      ctx.rotate(yeti.tilt * 0.35);
      var bob = state === "playing" ? Math.sin(performance.now() / 180) * 2.5 : Math.sin(performance.now() / 600) * 2;
      ctx.translate(0, bob);

      // Shadow
      ctx.fillStyle = "rgba(10,40,80,0.28)";
      ctx.beginPath(); ctx.ellipse(0, 58 - bob, 46, 10, 0, 0, Math.PI * 2); ctx.fill();

      // Feet (blue)
      ctx.fillStyle = "#3f8fe0";
      ctx.beginPath(); ctx.ellipse(-24, 50, 17, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(24, 50, 17, 10, 0, 0, Math.PI * 2); ctx.fill();

      // Official Lofi head sprite (supplied by Cipher), code-drawn fallback below
      if (yetiReady && yetiImg) {
        var squash = 1 + Math.sin(performance.now() / 180) * 0.02;
        ctx.save();
        ctx.scale(2 - squash, squash);
        ctx.drawImage(yetiImg, -62, -72, 124, 124);
        ctx.restore();
        ctx.restore();
        return;
      }

      // Body: fluffy white blob with scalloped edge
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      var bodyR = 46;
      for (var a = 0; a <= Math.PI * 2 + 0.01; a += Math.PI / 14) {
        var rr = bodyR + Math.sin(a * 7) * 4;
        var px = Math.cos(a) * rr * 0.94;
        var py = Math.sin(a) * rr + 6;
        if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(140,190,235,0.65)";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Belly
      ctx.fillStyle = "#e8f4ff";
      ctx.beginPath(); ctx.ellipse(0, 26, 25, 22, 0, 0, Math.PI * 2); ctx.fill();

      // Arms raised to catch (blue hands)
      var armLift = Math.min(14, Math.abs(yeti.vx) / 60);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 15;
      ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-36, 8); ctx.quadraticCurveTo(-56, -16 - armLift, -48, -38 - armLift); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(36, 8); ctx.quadraticCurveTo(56, -16 - armLift, 48, -38 - armLift); ctx.stroke();
      ctx.fillStyle = "#3f8fe0";
      ctx.beginPath(); ctx.arc(-48, -40 - armLift, 11, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(48, -40 - armLift, 11, 0, Math.PI * 2); ctx.fill();

      // Face
      ctx.fillStyle = "#d9ecff";
      ctx.beginPath(); ctx.ellipse(0, -18, 27, 23, 0, 0, Math.PI * 2); ctx.fill();

      // Goggles strap
      ctx.fillStyle = "#1d4e89";
      roundRect(-34, -34, 68, 13, 6); ctx.fill();
      // Goggle lenses
      [-15, 15].forEach(function (gx) {
        var lg = ctx.createLinearGradient(gx - 13, -38, gx + 13, -14);
        lg.addColorStop(0, "#9fe8ff");
        lg.addColorStop(1, "#2f7fe0");
        ctx.fillStyle = lg;
        ctx.beginPath(); ctx.arc(gx, -27, 13.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#123a68";
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.beginPath(); ctx.arc(gx - 4.5, -32, 3.6, 0, Math.PI * 2); ctx.fill();
      });
      // Eyes behind goggles (blink)
      var blinking = (yeti.blink % 3.4) > 3.24;
      if (!blinking) {
        ctx.fillStyle = "#0b2a4d";
        ctx.beginPath(); ctx.arc(-15, -26, 3.4, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(15, -26, 3.4, 0, Math.PI * 2); ctx.fill();
      }

      // Nose and smile
      ctx.fillStyle = "#7fb6e8";
      ctx.beginPath(); ctx.ellipse(0, -13, 4.5, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#1d4e89";
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(0, -10, 10, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      // Cheeks
      ctx.fillStyle = "rgba(255,150,170,0.55)";
      ctx.beginPath(); ctx.arc(-22, -8, 6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(22, -8, 6, 0, Math.PI * 2); ctx.fill();

      // Scarf
      ctx.fillStyle = "#4da2ff";
      roundRect(-26, 0, 52, 11, 5.5); ctx.fill();
      ctx.fillStyle = "#2f7fe0";
      roundRect(12, 8, 13, 26, 5); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(12, 26, 13, 3.5);

      ctx.restore();
    }

    function drawItem(item) {
      ctx.save();
      ctx.translate(item.x, item.y);
      if (item.type === "sui") {
        ctx.shadowColor = "rgba(111,227,255,0.95)";
        ctx.shadowBlur = 18;
        var g = ctx.createRadialGradient(-6, -7, 3, 0, 0, item.r + 4);
        g.addColorStop(0, "#c9f4ff");
        g.addColorStop(0.55, "#4da2ff");
        g.addColorStop(1, "#1d63d8");
        ctx.fillStyle = g;
        // Water drop shape
        ctx.beginPath();
        ctx.moveTo(0, -item.r - 7);
        ctx.quadraticCurveTo(item.r, -2, item.r * 0.82, item.r * 0.55);
        ctx.quadraticCurveTo(item.r * 0.5, item.r + 3, 0, item.r + 3);
        ctx.quadraticCurveTo(-item.r * 0.5, item.r + 3, -item.r * 0.82, item.r * 0.55);
        ctx.quadraticCurveTo(-item.r, -2, 0, -item.r - 7);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 15px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("S", 0, 5);
      } else if (item.type === "snow") {
        ctx.rotate(item.spin);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.shadowColor = "rgba(255,255,255,0.9)";
        ctx.shadowBlur = 12;
        for (var i = 0; i < 6; i++) {
          var a = (Math.PI / 3) * i;
          var ex = Math.cos(a) * item.r;
          var ey = Math.sin(a) * item.r;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(ex, ey); ctx.stroke();
          var bx = Math.cos(a) * item.r * 0.62;
          var by = Math.sin(a) * item.r * 0.62;
          [-0.7, 0.7].forEach(function (off) {
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(a + off) * 7, by + Math.sin(a + off) * 7);
            ctx.stroke();
          });
        }
        ctx.fillStyle = "#eaf7ff";
        ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, Math.PI * 2); ctx.fill();
      } else if (item.type === "bomb") {
        ctx.shadowColor = "rgba(255,90,110,0.8)";
        ctx.shadowBlur = 14;
        ctx.fillStyle = "#232733";
        ctx.beginPath(); ctx.arc(0, 3, item.r, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "#ff5a6e";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.28)";
        ctx.beginPath(); ctx.arc(-6, -3, 5, 0, Math.PI * 2); ctx.fill();
        // Fuse and spark
        ctx.strokeStyle = "#c9a86a";
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(2, -item.r + 2); ctx.quadraticCurveTo(9, -item.r - 9, 15, -item.r - 8); ctx.stroke();
        var spark = 3 + Math.sin(performance.now() / 60) * 1.6;
        ctx.fillStyle = "#ffd166";
        ctx.beginPath(); ctx.arc(16, -item.r - 8, spark, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ff8fa0";
        ctx.font = "800 10px Arial";
        ctx.textAlign = "center";
        ctx.fillText("FUD", 0, 7);
      } else { // red candle
        ctx.shadowColor = "rgba(255,90,110,0.85)";
        ctx.shadowBlur = 14;
        ctx.strokeStyle = "#ff5a6e";
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0, -item.r - 9); ctx.lineTo(0, item.r + 9); ctx.stroke();
        ctx.fillStyle = "#e63b52";
        roundRect(-10, -item.r, 20, item.r * 2, 3);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.fillRect(-10, -item.r, 6, item.r * 2);
      }
      ctx.restore();
    }

    function draw() {
      ctx.save();
      if (shake > 0) {
        ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      }
      drawBackground();
      items.forEach(drawItem);
      drawYeti();
      particles.forEach(function (p) {
        ctx.globalAlpha = 1 - p.age / p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      floaters.forEach(function (f) {
        ctx.globalAlpha = 1 - f.age / 0.95;
        ctx.fillStyle = f.color;
        ctx.font = "800 19px Arial";
        ctx.textAlign = "center";
        ctx.strokeStyle = "rgba(6,25,52,0.75)";
        ctx.lineWidth = 4;
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillText(f.text, f.x, f.y);
      });
      ctx.globalAlpha = 1;
      ctx.restore();

      if (flashRed > 0) {
        ctx.fillStyle = "rgba(230,59,82," + (flashRed * 0.55) + ")";
        ctx.fillRect(0, 0, W, H);
      }
      if (state === "paused") {
        ctx.fillStyle = "rgba(4,14,30,0.55)";
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 38px Arial";
        ctx.textAlign = "center";
        ctx.fillText("Paused", W / 2, H / 2 - 8);
        ctx.font = "600 17px Arial";
        ctx.fillStyle = "#bfe6ff";
        ctx.fillText("Press Space or tap Start to resume", W / 2, H / 2 + 28);
      }
    }

    function loop(ts) {
      var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
      lastTs = ts;
      if (state !== "paused") update(dt);
      draw();
      requestAnimationFrame(loop);
    }

    /* ----- Input ----- */

    function canvasX(clientX) {
      var rect = canvas.getBoundingClientRect();
      return (clientX - rect.left) / rect.width * W;
    }

    canvas.addEventListener("pointerdown", function (e) {
      pointerX = canvasX(e.clientX);
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", function (e) {
      if (e.pointerType === "mouse" || pointerX !== null) {
        pointerX = canvasX(e.clientX);
      }
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) {
      canvas.addEventListener(ev, function () {
        if (ev !== "pointerleave") pointerX = null;
      });
    });

    document.addEventListener("keydown", function (e) {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
      var k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") { keys.left = true; e.preventDefault(); }
      if (k === "arrowright" || k === "d") { keys.right = true; e.preventDefault(); }
      if (k === " ") {
        e.preventDefault();
        if (state === "playing") state = "paused";
        else if (state === "paused") state = "playing";
        else startGame();
      }
      if (k === "enter" && state !== "playing") startGame();
    });
    document.addEventListener("keyup", function (e) {
      var k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") keys.left = false;
      if (k === "arrowright" || k === "d") keys.right = false;
    });

    startBtn.addEventListener("click", function () {
      if (state === "paused") { state = "playing"; overlay.hidden = true; return; }
      startGame();
    });

    shareBtn.addEventListener("click", function () {
      var name = (nameInput.value || "").trim();
      var text = shareText(name, score, bestCombo) + " " + location.href;
      function done() { shareFeedback.textContent = "Score copied. Paste it anywhere to challenge your friends."; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
      } else {
        fallbackCopy(text);
        done();
      }
    });

    function fallbackCopy(text) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e) { /* clipboard unavailable */ }
      document.body.removeChild(ta);
    }

    document.getElementById("clear-scores").addEventListener("click", function () {
      localStorage.removeItem(LS_BOARD);
      renderBoard();
    });

    nameInput.addEventListener("change", function () {
      localStorage.setItem(LS_NAME, window.YetiLeaderboard ? window.YetiLeaderboard.sanitizeName(nameInput.value) : nameInput.value.trim());
    });

    renderBoard();
    updateHud();
    requestAnimationFrame(loop);
  })();
}
