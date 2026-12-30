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
   so backdating a fake legacy score does not work. */
var YETI_LEGACY_ENTRIES = {
  "cipher|435|1798501118084": true,
  "nex vold|430|1798501142674": true,
  "cipher|740|1798621779379": true,
  "dammy|760|1798623282982": true,
  "cipher|735|1798627765363": true,
  "yung|90|1798630927530": true,
  "simonelisha6|350|1798651322386": true,
  "yung|735|1798651472625": true,
  "yung|785|1798651584183": true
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
  compactNameKey: yetiCompactNameKey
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
            return {
              displayName: check.displayName,
              deviceId: myDevice,
              createdAt: (current && current.createdAt) || Date.now()
            };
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
          setStatus("Registered as " + check.displayName + ". This name is yours on this device.");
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
      deviceId: deviceId
    };
  })();
}
