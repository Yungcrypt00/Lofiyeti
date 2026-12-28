"use strict";

/* Shared live leaderboard for Yeti Flurry and Yeti Dash.
   Scores live under yetiScores/flurry and yetiScores/dash in Firebase
   Realtime Database. Local scores remain as an honest fallback and are
   merged without duplicating a score that already reached Firebase. */

var YETI_LEADERBOARD_MAX_SCORE = 1000000;
var YETI_LEADERBOARD_MAX_NAME = 18;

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
  return entries.slice().sort(function (a, b) {
    return b.score - a.score || (a.ts || 0) - (b.ts || 0) ||
      a.name.localeCompare(b.name);
  }).slice(0, 10);
}

function yetiMergeEntries(liveEntries, localEntries) {
  var seen = {};
  var merged = [];
  (liveEntries || []).forEach(function (entry) {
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
  sortEntries: yetiSortEntries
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
      var scoresRef = null;

      function isLive() {
        return liveEntries !== null;
      }

      function render() {
        var entries = yetiMergeEntries(liveEntries || [], getLocalEntries());
        if (statusEl) {
          statusEl.textContent = isLive()
            ? "Live global leaderboard, updated in real time."
            : "Local leaderboard. Live scores are unavailable right now.";
        }
        boardEl.innerHTML = "";
        if (emptyEl) emptyEl.style.display = entries.length ? "none" : "";
        entries.forEach(function (entry, index) {
          var li = document.createElement("li");
          var name = document.createElement("span");
          name.textContent = entry.name + " ";
          li.appendChild(document.createTextNode((index + 1) + ". "));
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
        scoresRef.orderByChild("score").limitToLast(10).on("value", function (snapshot) {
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
          var cleanName = yetiSanitizeName(name);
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
            ts: Math.floor(cleanTs)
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
}
