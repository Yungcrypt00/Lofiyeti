"use strict";

/* Shared live leaderboard for Yeti Flurry and Yeti Dash.
   Scores live under yetiScores/flurry and yetiScores/dash in Firebase
   Realtime Database. Local scores remain as an honest fallback and are
   merged without duplicating a score that already reached Firebase. */

var YETI_LEADERBOARD_MAX_SCORE = 1000000;
var YETI_LEADERBOARD_MAX_NAME = 18;

/* Exact pre-binding live entries (name|score|ts), snapshotted 2026-12-30
   before score-to-owner binding shipped. Only these unbound entries may
   display. Any later score without a matching owner deviceId is hidden,
   so backdating a fake legacy score does not work. Jack 705 added after
   audit: claimed username, score posted from old cached code with no
   deviceId, while his Dash score from the same device is bound. */
var YETI_LEGACY_ENTRIES = {
  "cipher|435|1798501118084": true,
  "nex vold|430|1798501142674": true,
  "cipher|740|1798621779379": true,
  "dammy|760|1798623282982": true,
  "cipher|735|1798627765363": true,
  "yung|90|1798630927530": true,
  "simonelisha6|350|1798651322386": true,
  "yung|735|1798651472625": true,
  "yung|785|1798651584183": true,
  "jack|705|1798652575730": true
};

function yetiNameKey(name) {
  return String(name == null ? "" : name).trim().toLowerCase();
}
function yetiCompactNameKey(name) {
  return yetiNameKey(name).replace(/[^a-z0-9_]/g, "");
}
function yetiIsLegacyEntry(entry) {
  if (!entry || entry.deviceId) return false;
  return !!YETI_LEGACY_ENTRIES[yetiNameKey(entry.name) + "|" + entry.score + "|" + entry.ts];
}
/* A live score counts only when bound to the device that owns the claimed
   username, or when it is an exact pre-binding legacy entry. Legacy names
   are reserved in the claim flow, so nobody can claim Dammy and inherit
   the 760. Cipher claimed before binding, so his legacy entries stay. */
function yetiIsBoundEntry(entry, usernames) {
  if (!entry) return false;
  if (entry.deviceId) {
    var claim = (usernames || {})[yetiNameKey(entry.name)];
    return !!(claim && claim.deviceId && claim.deviceId === entry.deviceId);
  }
  return yetiIsLegacyEntry(entry);
}
function yetiFilterBoundEntries(entries, usernames) {
  return (entries || []).filter(function (entry) {
    return yetiIsBoundEntry(entry, usernames);
  });
}
/* Reserved when a name already has legacy (or other-device bound) scores
   but no claim. Claiming it would look like inheriting that position. */
function yetiIsReservedName(normalized, scoreEntries, usernames, myDevice) {
  if ((usernames || {})[normalized]) return false;
  return (scoreEntries || []).some(function (entry) {
    if (!entry || yetiCompactNameKey(entry.name) !== normalized) return false;
    if (!entry.deviceId) return true;
    return entry.deviceId !== myDevice;
  });
}

function yetiSanitizeName(name) {
  var clean = String(name == null ? "" : name)
    .replace(/[<>&"'`]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, YETI_LEADERBOARD_MAX_NAME)
    .trim();
  return clean || "Anonymous Yeti";
}

function yetiSanitizeScore(score) {
  var value = Number(score);
  if (!isFinite(value) || value < 0 || value > YETI_LEADERBOARD_MAX_SCORE) return null;
  return Math.floor(value);
}

function yetiEscapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function yetiNormalizeEntry(entry, source) {
  if (!entry || typeof entry !== "object") return null;
  var score = yetiSanitizeScore(entry.score);
  if (score === null) return null;
  var ts = Number(entry.ts || entry.date || 0);
  if (!isFinite(ts) || ts < 0) ts = 0;
  var normalized = {
    name: yetiSanitizeName(entry.name),
    score: score,
    ts: Math.floor(ts),
    source: source || entry.source || "local"
  };
  if (typeof entry.deviceId === "string" && entry.deviceId) {
    normalized.deviceId = entry.deviceId.slice(0, 80);
  }
  ["combo", "meters", "coins"].forEach(function (key) {
    var value = Number(entry[key]);
    if (isFinite(value) && value >= 0) normalized[key] = Math.floor(value);
  });
  return normalized;
}

function yetiEntryKey(entry) {
  if (entry.ts) {
    return entry.name.toLowerCase() + "|" + entry.score + "|" + entry.ts;
  }
  return entry.name.toLowerCase() + "|" + entry.score + "|local|" +
    (entry.meters || 0) + "|" + (entry.coins || 0) + "|" + (entry.combo || 0);
}

function yetiSortEntries(entries) {
  var bestByName = {};
  (entries || []).forEach(function (entry) {
    var key = String(entry.name || "").toLowerCase();
    var current = bestByName[key];
    if (!current || entry.score > current.score ||
        (entry.score === current.score && (entry.ts || 0) < (current.ts || 0))) {
      bestByName[key] = entry;
    }
  });
  return Object.keys(bestByName).map(function (key) { return bestByName[key]; })
    .sort(function (a, b) {
      return b.score - a.score || (a.ts || 0) - (b.ts || 0) ||
        a.name.localeCompare(b.name);
    }).slice(0, 10);
}

var YETI_RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function yetiFormatRecoveryCode(raw) {
  var clean = String(raw == null ? "" : raw).toUpperCase().replace(/[^A-Z0-9]/g, "");
  var groups = [];
  for (var i = 0; i < clean.length; i += 4) groups.push(clean.slice(i, i + 4));
  return groups.join("-");
}
function yetiNormalizeRecoveryCode(code) {
  return String(code == null ? "" : code).toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function yetiValidateUsername(name) {
  var clean = String(name == null ? "" : name).trim();
  if (!/^[A-Za-z0-9_]{3,18}$/.test(clean)) {
    return { ok: false, error: "Use 3 to 18 letters, numbers or underscores. No spaces." };
  }
  return { ok: true, displayName: clean, normalized: clean.toLowerCase() };
}

function yetiMergeEntries(liveEntries, localEntries, usernames) {
  var seen = {};
  var merged = [];
  var boundLive = usernames === undefined
    ? (liveEntries || [])
    : yetiFilterBoundEntries(liveEntries || [], usernames || {});
  boundLive.forEach(function (entry) {
    var normalized = yetiNormalizeEntry(entry, "live");
    if (!normalized) return;
    var key = yetiEntryKey(normalized);
    if (seen[key]) return;
    seen[key] = true;
    merged.push(normalized);
  });
  (localEntries || []).forEach(function (entry) {
    var normalized = yetiNormalizeEntry(entry, "local");
    if (!normalized) return;
    if (usernames !== undefined && normalized.deviceId &&
        !yetiIsBoundEntry(normalized, usernames || {})) return;
    var key = yetiEntryKey(normalized);
    if (seen[key]) return;
    seen[key] = true;
    merged.push(normalized);
  });
  return yetiSortEntries(merged);
}

var YetiLeaderboardLogic = {
  MAX_SCORE: YETI_LEADERBOARD_MAX_SCORE,
  sanitizeName: yetiSanitizeName,
  sanitizeScore: yetiSanitizeScore,
  escapeHtml: yetiEscapeHtml,
  normalizeEntry: yetiNormalizeEntry,
  mergeEntries: yetiMergeEntries,
  sortEntries: yetiSortEntries,
  validateUsername: yetiValidateUsername,
  isLegacyEntry: yetiIsLegacyEntry,
  isBoundEntry: yetiIsBoundEntry,
  filterBoundEntries: yetiFilterBoundEntries,
  isReservedName: yetiIsReservedName,
  nameKey: yetiNameKey,
  compactNameKey: yetiCompactNameKey,
  formatRecoveryCode: yetiFormatRecoveryCode,
  normalizeRecoveryCode: yetiNormalizeRecoveryCode
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = YetiLeaderboardLogic;
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  window.YetiLeaderboard = {
    sanitizeName: yetiSanitizeName,
    sanitizeScore: yetiSanitizeScore,
    escapeHtml: yetiEscapeHtml,
    mergeEntries: yetiMergeEntries,

    create: function (options) {
      var game = options.game === "dash" ? "dash" : "flurry";
      var boardEl = options.boardEl;
      var emptyEl = options.emptyEl;
      var statusEl = options.statusEl;
      var getLocalEntries = options.getLocalEntries || function () { return []; };
      var formatExtra = options.formatExtra || function () { return ""; };
      var liveEntries = null;
      var usernames = null;
      var scoresRef = null;

      function isLive() {
        return liveEntries !== null;
      }

      function render() {
        var entries = yetiMergeEntries(liveEntries || [], getLocalEntries(),
          liveEntries === null ? undefined : (usernames || {}));
        if (statusEl) {
          statusEl.textContent = isLive()
            ? "Live global leaderboard, updated in real time."
            : "Local leaderboard. Live scores are unavailable right now.";
        }
        boardEl.innerHTML = "";
        if (emptyEl) emptyEl.style.display = entries.length ? "none" : "";
        entries.forEach(function (entry) {
          var li = document.createElement("li");
          var name = document.createElement("span");
          name.textContent = entry.name + " ";
          li.appendChild(name);

          var extraText = formatExtra(entry);
          if (entry.source === "local" && isLive()) {
            extraText = extraText ? extraText + " (local)" : "(local)";
          }
          if (extraText) {
            var extra = document.createElement("span");
            extra.textContent = extraText + " ";
            li.appendChild(extra);
          }

          var pts = document.createElement("span");
          pts.className = "pts";
          pts.textContent = entry.score + " pts";
          li.appendChild(pts);
          boardEl.appendChild(li);
        });
      }

      function markLocal() {
        liveEntries = null;
        render();
      }

      try {
        var config = window.YETI_FIREBASE_CONFIG;
        if (!config || !window.firebase ||
            typeof window.firebase.initializeApp !== "function" ||
            typeof window.firebase.database !== "function") {
          throw new Error("Firebase unavailable");
        }
        var app = window.firebase.apps && window.firebase.apps.length
          ? window.firebase.app()
          : window.firebase.initializeApp(config);
        scoresRef = window.firebase.database(app).ref("yetiScores/" + game);
        window.firebase.database(app).ref("yetiScores/usernames").on("value", function (snapshot) {
          usernames = snapshot.val() || {};
          render();
        }, function () { usernames = usernames || {}; });
        scoresRef.orderByChild("score").limitToLast(50).on("value", function (snapshot) {
          var entries = [];
          snapshot.forEach(function (child) {
            entries.push(child.val());
          });
          liveEntries = entries;
          render();
        }, function () {
          markLocal();
        });
      } catch (error) {
        scoresRef = null;
      }

      render();

      return {
        isLive: isLive,
        refreshLocal: render,
        submit: function (name, score, ts) {
          var registered = window.YetiUsername ? window.YetiUsername.getRegistered() : null;
          if (!registered) {
            if (window.YetiUsername) window.YetiUsername.promptRegister();
            render();
            return Promise.resolve(false);
          }
          var cleanName = registered.displayName;
          var cleanScore = yetiSanitizeScore(score);
          var cleanTs = Number(ts);
          if (!scoresRef || cleanScore === null) {
            render();
            return Promise.resolve(false);
          }
          if (!isFinite(cleanTs) || cleanTs <= 0) cleanTs = Date.now();
          return scoresRef.push({
            name: cleanName,
            score: cleanScore,
            ts: Math.floor(cleanTs),
            deviceId: window.YetiUsername.deviceId()
          }).then(function () {
            return true;
          }).catch(function () {
            markLocal();
            return false;
          });
        }
      };
    }
  };

  /* Unique username registration. Claims live under
     yetiScores/usernames/{normalized} so the existing database rules
     (yetiScores read/write) already cover them. A Firebase transaction
     makes the claim atomic: first device wins, case-insensitive. */
  window.YetiUsername = (function () {
    var LS_DEVICE = "yeti-device-id";
    var LS_USER = "yeti-username";
    var db = null;
    var inputEl = null;
    var statusEl = null;
    var buttonEl = null;
    var recoveryBoxEl = null;
    var recoveryCodeEl = null;
    var generateBtnEl = null;
    var reclaimBoxEl = null;
    var reclaimNameEl = null;
    var reclaimCodeEl = null;
    var LS_ATTEMPTS = "yeti-recovery-attempts";

    function deviceId() {
      var id = null;
      try { id = localStorage.getItem(LS_DEVICE); } catch (e) {}
      if (!id) {
        id = "dev-" + Date.now().toString(36) + "-" +
          Math.random().toString(36).slice(2, 12) +
          Math.random().toString(36).slice(2, 12);
        try { localStorage.setItem(LS_DEVICE, id); } catch (e) {}
      }
      return id;
    }
    function getRegistered() {
      try {
        var raw = JSON.parse(localStorage.getItem(LS_USER) || "null");
        if (raw && raw.displayName && raw.normalized) return raw;
      } catch (e) {}
      return null;
    }
    function setRegistered(user) {
      try {
        if (user) localStorage.setItem(LS_USER, JSON.stringify(user));
        else localStorage.removeItem(LS_USER);
      } catch (e) {}
    }
    function database() {
      if (db) return db;
      var config = window.YETI_FIREBASE_CONFIG;
      if (!config || !window.firebase) return null;
      var app = window.firebase.apps && window.firebase.apps.length
        ? window.firebase.app()
        : window.firebase.initializeApp(config);
      db = window.firebase.database(app);
      return db;
    }
    function setStatus(text) { if (statusEl) statusEl.textContent = text; }
    function refreshUi() {
      var reg = getRegistered();
      if (inputEl && reg && document.activeElement !== inputEl) {
        inputEl.value = reg.displayName;
      }
      if (buttonEl) buttonEl.textContent = reg ? "Change username" : "Claim username";
      if (reg) setStatus("Registered as " + reg.displayName + ". This name is yours on this device.");
      else setStatus("Claim a unique username to play and rank globally. One name, one player.");
      updateGenerateButton();
    }

    function generateRecoveryCode() {
      var bytes = new Uint8Array(20);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(bytes);
      } else {
        for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      var raw = "";
      for (var j = 0; j < bytes.length; j++) {
        raw += YETI_RECOVERY_ALPHABET[bytes[j] % YETI_RECOVERY_ALPHABET.length];
      }
      return yetiFormatRecoveryCode(raw);
    }
    function hashRecoveryCode(normalized, code) {
      var text = normalized + ":" + yetiNormalizeRecoveryCode(code);
      if (!(window.crypto && window.crypto.subtle && window.TextEncoder)) {
        return Promise.reject(new Error("Secure hashing unavailable"));
      }
      return window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
        .then(function (buffer) {
          return Array.prototype.map.call(new Uint8Array(buffer), function (b) {
            return ("0" + b.toString(16)).slice(-2);
          }).join("");
        });
    }
    function showRecoveryCode(code) {
      if (!recoveryBoxEl || !recoveryCodeEl) return;
      recoveryCodeEl.textContent = code;
      recoveryBoxEl.style.display = "";
      recoveryBoxEl.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    function hideRecoveryCode() {
      if (recoveryCodeEl) recoveryCodeEl.textContent = "";
      if (recoveryBoxEl) recoveryBoxEl.style.display = "none";
    }
    function recoveryAttempts() {
      try {
        var list = JSON.parse(localStorage.getItem(LS_ATTEMPTS) || "[]");
        var cutoff = Date.now() - 10 * 60 * 1000;
        return (Array.isArray(list) ? list : []).filter(function (ts) { return ts > cutoff; });
      } catch (e) { return []; }
    }
    function recordRecoveryAttempt() {
      var list = recoveryAttempts();
      list.push(Date.now());
      try { localStorage.setItem(LS_ATTEMPTS, JSON.stringify(list)); } catch (e) {}
      return list;
    }
    function clearRecoveryAttempts() {
      try { localStorage.removeItem(LS_ATTEMPTS); } catch (e) {}
    }
    function updateGenerateButton() {
      if (!generateBtnEl) return;
      var reg = getRegistered();
      generateBtnEl.style.display = reg ? "" : "none";
      if (!reg) return;
      var databaseRef = database();
      if (!databaseRef) { generateBtnEl.textContent = "Generate recovery code"; return; }
      databaseRef.ref("yetiScores/usernames/" + reg.normalized).once("value")
        .then(function (snap) {
          var value = snap.val();
          if (value && value.deviceId !== deviceId()) {
            setRegistered(null);
            refreshUi();
            setStatus(reg.displayName + " was recovered on another device. Claim a name or recover it here with your recovery code.");
            return;
          }
          generateBtnEl.textContent = value && value.recoveryHash
            ? "Rotate recovery code" : "Generate recovery code";
        }).catch(function () {});
    }
    function generateForRegistered() {
      var reg = getRegistered();
      var databaseRef = database();
      if (!reg || !databaseRef) { setStatus("Claim a username first."); return Promise.resolve(false); }
      var code = generateRecoveryCode();
      if (generateBtnEl) generateBtnEl.disabled = true;
      return hashRecoveryCode(reg.normalized, code).then(function (hash) {
        return databaseRef.ref("yetiScores/usernames/" + reg.normalized)
          .transaction(function (current) {
            if (!current || current.deviceId !== deviceId()) return undefined;
            var next = {};
            Object.keys(current).forEach(function (key) { next[key] = current[key]; });
            next.recoveryHash = hash;
            return next;
          });
      }).then(function (result) {
        if (result.committed) {
          showRecoveryCode(code);
          setStatus("Recovery code generated for " + reg.displayName + ". Save it now, it will not be shown again.");
          updateGenerateButton();
          return true;
        }
        setStatus("Could not generate a recovery code. This device may no longer own the name.");
        return false;
      }).catch(function () {
        setStatus("Recovery code generation failed. Check connection and try again.");
        return false;
      }).then(function (ok) {
        if (generateBtnEl) generateBtnEl.disabled = false;
        return ok;
      });
    }
    function reclaim(rawName, rawCode) {
      var check = yetiValidateUsername(rawName);
      if (!check.ok) { setStatus(check.error); return Promise.resolve(false); }
      if (yetiNormalizeRecoveryCode(rawCode).length < 16) {
        setStatus("Enter the full recovery code for " + check.displayName + ".");
        return Promise.resolve(false);
      }
      var attempts = recoveryAttempts();
      if (attempts.length >= 5) {
        var waitMin = Math.max(1, Math.ceil((attempts[0] + 10 * 60 * 1000 - Date.now()) / 60000));
        setStatus("Too many recovery attempts. Try again in about " + waitMin + " minute" + (waitMin === 1 ? "" : "s") + ".");
        return Promise.resolve(false);
      }
      var databaseRef = database();
      if (!databaseRef) { setStatus("Live recovery is unavailable right now. Check connection and retry."); return Promise.resolve(false); }
      var ref = databaseRef.ref("yetiScores/usernames/" + check.normalized);
      setStatus("Checking recovery code for " + check.displayName + "...");
      return Promise.all([ref.once("value"), hashRecoveryCode(check.normalized, rawCode)])
        .then(function (results) {
          var current = results[0].val();
          var hash = results[1];
          if (!current || !current.recoveryHash) {
            recordRecoveryAttempt();
            setStatus("No recovery code is set for " + check.displayName + ". It can only be generated on the device that owns the name.");
            return false;
          }
          if (hash !== current.recoveryHash) {
            var list = recordRecoveryAttempt();
            setStatus("Wrong recovery code for " + check.displayName + ". " +
              Math.max(0, 5 - list.length) + " attempt" + (5 - list.length === 1 ? "" : "s") + " left before a pause.");
            return false;
          }
          var newCode = generateRecoveryCode();
          return hashRecoveryCode(check.normalized, newCode).then(function (newHash) {
            return ref.transaction(function (latest) {
              if (!latest || latest.recoveryHash !== hash) return undefined;
              var next = {};
              Object.keys(latest).forEach(function (key) { next[key] = latest[key]; });
              next.deviceId = deviceId();
              next.recoveryHash = newHash;
              next.recoveredAt = Date.now();
              return next;
            }).then(function (result) {
              if (!result.committed) {
                setStatus("Recovery failed because the name changed during the attempt. Try again.");
                return false;
              }
              clearRecoveryAttempts();
              var value = result.snapshot.val();
              setRegistered({ displayName: value.displayName || check.displayName, normalized: check.normalized });
              if (inputEl) inputEl.value = value.displayName || check.displayName;
              if (reclaimCodeEl) reclaimCodeEl.value = "";
              refreshUi();
              showRecoveryCode(newCode);
              setStatus("Recovered " + check.displayName + " on this device. Save your new recovery code now, the old one no longer works.");
              return true;
            });
          });
        }).catch(function () {
          setStatus("Recovery failed. Check connection and try again.");
          return false;
        });
    }
    function claim(rawName) {
      var check = yetiValidateUsername(rawName);
      if (!check.ok) { setStatus(check.error); return Promise.resolve(false); }
      var databaseRef = database();
      if (!databaseRef) { setStatus("Live registration is unavailable right now. Check connection and retry."); return Promise.resolve(false); }
      var myDevice = deviceId();
      var previous = getRegistered();
      if (buttonEl) buttonEl.disabled = true;
      setStatus("Checking if " + check.displayName + " is available...");
      var ref = databaseRef.ref("yetiScores/usernames/" + check.normalized);
      var candidateCode = generateRecoveryCode();
      var candidateHash = null;
      return hashRecoveryCode(check.normalized, candidateCode).then(function (hash) {
        candidateHash = hash;
        return Promise.all([
        ref.once("value"),
        databaseRef.ref("yetiScores/flurry").once("value"),
        databaseRef.ref("yetiScores/dash").once("value"),
        databaseRef.ref("yetiScores/usernames").once("value")
      ]).then(function (snaps) {
        var existing = snaps[0].val();
        if (existing && existing.deviceId === myDevice) return true;
        if (existing) {
          setStatus(check.displayName + " is already taken by another player. Pick a different name.");
          return false;
        }
        var scoreEntries = [];
        [snaps[1], snaps[2]].forEach(function (snap) {
          snap.forEach(function (child) { scoreEntries.push(child.val()); });
        });
        if (yetiIsReservedName(check.normalized, scoreEntries, snaps[3].val() || {}, myDevice)) {
          setStatus(check.displayName + " is reserved from the early leaderboard and cannot be claimed. Pick a different name.");
          return false;
        }
        return true;
      }).then(function (allowed) {
        if (!allowed) return { committed: false, snapshot: null, blocked: true };
        return ref.transaction(function (current) {
          if (current === null || current.deviceId === myDevice) {
            var next = {
              displayName: check.displayName,
              deviceId: myDevice,
              createdAt: (current && current.createdAt) || Date.now(),
              recoveryHash: (current && current.recoveryHash) || candidateHash
            };
            if (current && current.recoveredAt) next.recoveredAt = current.recoveredAt;
            return next;
          }
          return undefined; /* abort: taken by another device */
        });
      }).then(function (result) {
        if (result.blocked) return false;
        var value = result.snapshot && result.snapshot.val();
        if (result.committed && value && value.deviceId === myDevice) {
          setRegistered({ displayName: check.displayName, normalized: check.normalized });
          if (previous && previous.normalized !== check.normalized) {
            var oldRef = databaseRef.ref("yetiScores/usernames/" + previous.normalized);
            oldRef.transaction(function (current) {
              if (current && current.deviceId === myDevice) return null;
              return undefined;
            }).catch(function () {});
          }
          refreshUi();
          if (value.recoveryHash === candidateHash) {
            showRecoveryCode(candidateCode);
            setStatus("Registered as " + check.displayName + ". Save your recovery code now, it will not be shown again.");
          } else {
            setStatus("Registered as " + check.displayName + ". This name is yours on this device.");
          }
          return true;
        }
        setStatus(check.displayName + " is already taken by another player. Pick a different name.");
        return false;
        }).catch(function () {
          setStatus("Registration failed. Check connection and try again.");
          return false;
        }).then(function (ok) {
          if (buttonEl) buttonEl.disabled = false;
          return ok;
        });
      }).catch(function () {
        if (buttonEl) buttonEl.disabled = false;
        setStatus("Secure recovery code generation is unavailable in this browser. Try a current browser over HTTPS.");
        return false;
      });
    }
    function promptRegister() {
      refreshUi();
      setStatus("Claim a unique username to play and rank globally. One name, one player.");
      if (inputEl) { inputEl.scrollIntoView({ block: "center", behavior: "smooth" }); inputEl.focus({ preventScroll: true }); }
    }
    function requireRegistered() {
      if (getRegistered()) return true;
      promptRegister();
      return false;
    }
    function init() {
      inputEl = document.getElementById("player-name");
      if (!inputEl || document.getElementById("claim-username-btn")) return;
      var label = document.querySelector('label[for="player-name"]');
      if (label) label.textContent = "Unique username";
      inputEl.placeholder = "e.g. Cipher";
      inputEl.setAttribute("pattern", "[A-Za-z0-9_]{3,18}");
      var row = document.createElement("div");
      row.className = "username-row";
      buttonEl = document.createElement("button");
      buttonEl.id = "claim-username-btn";
      buttonEl.type = "button";
      buttonEl.className = "ghost username-claim-btn";
      statusEl = document.createElement("p");
      statusEl.id = "username-status";
      statusEl.className = "feedback username-status";
      statusEl.setAttribute("aria-live", "polite");
      inputEl.parentNode.insertBefore(row, inputEl.nextSibling);
      row.appendChild(buttonEl);
      row.parentNode.insertBefore(statusEl, row.nextSibling);
      recoveryBoxEl = document.createElement("div");
      recoveryBoxEl.className = "recovery-box";
      recoveryBoxEl.style.display = "none";
      var recoveryTitle = document.createElement("p");
      recoveryTitle.className = "recovery-title";
      recoveryTitle.textContent = "Your recovery code. Save it now, it will not be shown again. Anyone with this code can reclaim your username.";
      recoveryCodeEl = document.createElement("code");
      recoveryCodeEl.className = "recovery-code";
      var copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "ghost recovery-btn";
      copyBtn.textContent = "Copy recovery code";
      copyBtn.addEventListener("click", function () {
        var code = recoveryCodeEl.textContent;
        if (!code) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(function () {
            copyBtn.textContent = "Copied";
          }).catch(function () { copyBtn.textContent = "Copy failed, save it manually"; });
        } else {
          copyBtn.textContent = "Save it manually";
        }
      });
      var savedBtn = document.createElement("button");
      savedBtn.type = "button";
      savedBtn.className = "ghost recovery-btn";
      savedBtn.textContent = "I saved it";
      savedBtn.addEventListener("click", hideRecoveryCode);
      recoveryBoxEl.appendChild(recoveryTitle);
      recoveryBoxEl.appendChild(recoveryCodeEl);
      recoveryBoxEl.appendChild(copyBtn);
      recoveryBoxEl.appendChild(savedBtn);
      statusEl.parentNode.insertBefore(recoveryBoxEl, statusEl.nextSibling);

      generateBtnEl = document.createElement("button");
      generateBtnEl.type = "button";
      generateBtnEl.className = "ghost username-claim-btn recovery-generate-btn";
      generateBtnEl.textContent = "Generate recovery code";
      generateBtnEl.addEventListener("click", generateForRegistered);
      recoveryBoxEl.parentNode.insertBefore(generateBtnEl, recoveryBoxEl.nextSibling);

      var reclaimToggle = document.createElement("button");
      reclaimToggle.type = "button";
      reclaimToggle.className = "ghost username-claim-btn recovery-toggle-btn";
      reclaimToggle.textContent = "Recover username on this device";
      generateBtnEl.parentNode.insertBefore(reclaimToggle, generateBtnEl.nextSibling);

      reclaimBoxEl = document.createElement("div");
      reclaimBoxEl.className = "recovery-box reclaim-box";
      reclaimBoxEl.style.display = "none";
      reclaimNameEl = document.createElement("input");
      reclaimNameEl.type = "text";
      reclaimNameEl.maxLength = 18;
      reclaimNameEl.placeholder = "Username to recover";
      reclaimNameEl.autocomplete = "nickname";
      reclaimCodeEl = document.createElement("input");
      reclaimCodeEl.type = "text";
      reclaimCodeEl.placeholder = "Recovery code";
      reclaimCodeEl.autocomplete = "off";
      var reclaimBtn = document.createElement("button");
      reclaimBtn.type = "button";
      reclaimBtn.className = "ghost username-claim-btn";
      reclaimBtn.textContent = "Recover with code";
      reclaimBtn.addEventListener("click", function () {
        reclaim(reclaimNameEl.value, reclaimCodeEl.value);
      });
      reclaimBoxEl.appendChild(reclaimNameEl);
      reclaimBoxEl.appendChild(reclaimCodeEl);
      reclaimBoxEl.appendChild(reclaimBtn);
      reclaimToggle.parentNode.insertBefore(reclaimBoxEl, reclaimToggle.nextSibling);
      reclaimToggle.addEventListener("click", function () {
        reclaimBoxEl.style.display = reclaimBoxEl.style.display === "none" ? "" : "none";
        if (reclaimBoxEl.style.display === "") reclaimNameEl.focus();
      });

      buttonEl.addEventListener("click", function () { claim(inputEl.value); });
      inputEl.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); claim(inputEl.value); }
      });
      var reg = getRegistered();
      if (reg) inputEl.value = reg.displayName;
      refreshUi();
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else { init(); }
    return {
      getRegistered: getRegistered,
      claim: claim,
      promptRegister: promptRegister,
      requireRegistered: requireRegistered,
      validate: yetiValidateUsername,
      deviceId: deviceId,
      reclaim: reclaim,
      generateRecoveryCode: generateForRegistered
    };
  })();
}
