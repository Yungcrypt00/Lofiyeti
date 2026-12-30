// Optional Sui testnet anchored scores. Firebase stays the primary board.
// Any failure here is silent for gameplay: panel shows unavailable, play goes on.
// Anchoring proves who claimed what score and when. It does not prove the run.
(function () {
  "use strict";
  var cfg = window.YETI_SUI || {};
  var game = document.body.getAttribute("data-game") === "dash" ? "dash" : "flurry";
  var listEl = document.getElementById("sui-leaderboard");
  var statusEl = document.getElementById("sui-status");
  var connectBtn = document.getElementById("sui-connect");
  var anchorBtn = document.getElementById("sui-anchor");
  if (!listEl || !statusEl) return;

  var wallet = null;
  var account = null;
  var lastScore = null;
  var cache = { at: 0, entries: null };

  function setStatus(text) { statusEl.textContent = text; }
  function shortAddr(a) { return a ? a.slice(0, 6) + "..." + a.slice(-4) : ""; }

  function render(entries) {
    listEl.innerHTML = "";
    if (!entries || !entries.length) {
      var li = document.createElement("li");
      li.textContent = "No anchored scores yet. Be the first on-chain.";
      listEl.appendChild(li);
      return;
    }
    entries.forEach(function (e) {
      var li = document.createElement("li");
      var left = document.createElement("span");
      left.textContent = e.name + " (" + shortAddr(e.player) + ")";
      var right = document.createElement("strong");
      right.textContent = e.score + " pts";
      li.appendChild(left);
      li.appendChild(right);
      listEl.appendChild(li);
    });
  }

  function fetchBoard() {
    var boardId = cfg.boards && cfg.boards[game];
    if (!cfg.packageId || !boardId) {
      setStatus("On-chain board is being deployed on Sui testnet.");
      render([]);
      return Promise.resolve();
    }
    if (cache.entries && Date.now() - cache.at < 30000) {
      render(cache.entries);
      return Promise.resolve();
    }
    var query = "query($a:SuiAddress!){ object(address:$a){ asMoveObject{ contents{ json } } } }";
    return fetch(cfg.graphql, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: query, variables: { a: boardId } })
    }).then(function (r) { return r.json(); }).then(function (d) {
      var json = d && d.data && d.data.object && d.data.object.asMoveObject &&
        d.data.object.asMoveObject.contents && d.data.object.asMoveObject.contents.json;
      if (!json) throw new Error("no board");
      var entries = (json.entries || []).map(function (e) {
        return { name: e.name, player: e.player, score: Number(e.score) };
      });
      cache = { at: Date.now(), entries: entries };
      render(entries);
      setStatus("Anchored scores on Sui testnet. Total anchored runs: " + (json.total_runs || 0) + ".");
    }).catch(function () {
      setStatus("On-chain board unavailable right now. The live board above still works.");
      render([]);
    });
  }

  // Wallet Standard discovery, no dependency until a wallet actually appears.
  var wallets = [];
  window.addEventListener("wallet-standard:register-wallet", function (ev) {
    try {
      ev.detail.register({
        register: function (w) {
          if (w && w.features && w.features["sui:signAndExecuteTransaction"]) {
            wallets.push(w);
            if (connectBtn) connectBtn.hidden = false;
          }
          return function () {};
        }
      });
    } catch (e) { /* ignore */ }
  });
  window.dispatchEvent(new Event("wallet-standard:app-ready"));

  function connect() {
    if (!wallets.length) {
      setStatus("No Sui wallet found in this browser. Anchoring needs a desktop Sui wallet on testnet.");
      return;
    }
    wallet = wallets[0];
    var feature = wallet.features["standard:connect"];
    if (!feature) { setStatus("Wallet does not support connect."); return; }
    feature.connect().then(function (res) {
      account = (res.accounts && res.accounts[0]) || (wallet.accounts && wallet.accounts[0]);
      if (!account) throw new Error("no account");
      connectBtn.textContent = "Connected " + shortAddr(account.address);
      setStatus("Wallet connected on testnet. Finish a run, then anchor your score.");
      updateAnchor();
    }).catch(function () {
      setStatus("Wallet connection cancelled.");
    });
  }

  function updateAnchor() {
    if (!anchorBtn) return;
    anchorBtn.hidden = !(account && lastScore && lastScore.score > 0);
    if (lastScore) {
      anchorBtn.textContent = "Anchor " + lastScore.score + " pts on Sui testnet";
    }
  }

  function anchor() {
    if (!account || !lastScore || !cfg.packageId) return;
    anchorBtn.disabled = true;
    setStatus("Preparing transaction...");
    import("https://esm.sh/@mysten/sui@3.2.0/transactions").then(function (mod) {
      var tx = new mod.Transaction();
      var nameBytes = Array.from(new TextEncoder().encode(lastScore.name.slice(0, 18)));
      tx.moveCall({
        target: cfg.packageId + "::leaderboard::submit",
        arguments: [
          tx.object(cfg.boards[game]),
          tx.pure.vector("u8", nameBytes),
          tx.pure.u64(lastScore.score)
        ]
      });
      var feature = wallet.features["sui:signAndExecuteTransaction"];
      return feature.signAndExecuteTransaction({
        transaction: tx,
        account: account,
        chain: "sui:testnet"
      });
    }).then(function (res) {
      var digest = res && (res.digest || (res.effects && res.effects.transactionDigest));
      cache.at = 0;
      if (digest) {
        statusEl.innerHTML = "";
        var a = document.createElement("a");
        a.href = cfg.explorer + "/tx/" + digest;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = "Anchored on Sui testnet. View transaction.";
        statusEl.appendChild(a);
      } else {
        setStatus("Anchored on Sui testnet.");
      }
      setTimeout(fetchBoard, 2500);
    }).catch(function (err) {
      setStatus("Anchor failed or cancelled. Need testnet SUI for gas? Get free testnet SUI at faucet.sui.io, then retry.");
    }).then(function () { anchorBtn.disabled = false; });
  }

  if (connectBtn) connectBtn.addEventListener("click", connect);
  if (anchorBtn) anchorBtn.addEventListener("click", anchor);

  window.YetiSui = {
    setLastScore: function (g, score, name) {
      if (g !== game) return;
      lastScore = { score: Math.floor(score), name: name || "Yeti" };
      updateAnchor();
    },
    refresh: fetchBoard
  };

  fetchBoard();
})();
