/* 界面逻辑：题库 → 对局 → 裁决 → 揭晓。 */
(function () {
  "use strict";

  var $ = function (sel) { return document.querySelector(sel); };
  var state = { gm: null, over: false, factCount: 0, nudged: false, theory: "" };
  var CHIPS = ["他是在找什么东西吗？", "这件事和钱有关吗？", "现场还有别人吗？", "他认识店员吗？"];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------------- 视图切换 ---------------- */
  function switchView(name) {
    document.querySelectorAll(".view").forEach(function (v) {
      v.classList.toggle("is-active", v.id === "view-" + name);
    });
    document.querySelectorAll(".tab").forEach(function (t) {
      t.classList.toggle("is-active", t.dataset.view === name);
    });
  }

  function diffClass(d) {
    return d === "红汤" ? " hot" : d === "黑汤" ? " dark" : "";
  }

  /* ---------------- 题库 ---------------- */
  var query = "";

  function haystack(soup) {
    return [soup.title, soup.difficulty]
      .concat(soup.tags || [], [soup.surface])
      .join(" ")
      .toLowerCase();
  }

  function renderDeck() {
    var grid = $("#deck-grid");
    var all = window.SOUPS || [];
    var q = query.trim().toLowerCase();
    var list = q ? all.filter(function (s) { return haystack(s).indexOf(q) !== -1; }) : all;

    grid.innerHTML = "";
    if (!list.length) {
      grid.innerHTML = '<div class="empty">没有匹配的题目</div>';
    }

    list.forEach(function (soup) {
      var card = document.createElement("article");
      card.className = "card";
      card.tabIndex = 0;
      card.innerHTML =
        '<div class="card-cover ' + (soup.cover ? "" : "placeholder") + '"' +
        (soup.cover ? ' style="background-image:url(\'' + esc(soup.cover) + '\')"' : "") + ">" +
        '<button type="button" class="cover-diff' + diffClass(soup.difficulty) +
        '" title="难度说明">' + esc(soup.difficulty) + "</button>" +
        "</div>" +
        '<div class="card-body">' +
        '<div class="card-title' + (soup.cover ? " sr-only" : "") + '">' + esc(soup.title) + "</div>" +
        '<div class="card-tags">' +
        (soup.tags || []).map(function (t) { return '<span class="badge ghost">' + esc(t) + "</span>"; }).join("") +
        "</div>" +
        '<p class="card-excerpt">' + esc(soup.surface) + "</p>" +
        "</div>";
      var open = function () { startGame(soup); };
      card.addEventListener("click", open);
      card.addEventListener("keydown", function (e) {
        if (e.target !== card) return;
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
      });
      var badge = card.querySelector(".cover-diff");
      if (badge) {
        badge.addEventListener("click", function (e) {
          e.stopPropagation();
          showDifficulty();
        });
        badge.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            showDifficulty();
          }
        });
      }
      grid.appendChild(card);
    });

    var count = $("#deck-count");
    if (count) {
      count.textContent = q
        ? "匹配 " + list.length + " / " + all.length + " 道"
        : "共 " + all.length + " 道";
    }
    var clear = $("#search-clear");
    if (clear) clear.hidden = !q;
    var box = $("#search");
    if (box && box.value !== query) box.value = query;
  }

  function showDifficulty() {
    switchView("about");
    var el = document.getElementById("difficulty");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------------- 开局 ---------------- */
  function startGame(raw) {
    state.gm = window.SoupEngine.createGM(raw);
    state.over = false;
    state.factCount = 0;
    state.nudged = false;
    state.theory = "";
    var soup = state.gm.soup;

    // 封面本身就是海报，标题和标签已经画在上面；只有导入的题没有封面时才用人话补一遍
    var hasCover = !!soup.cover;
    $("#game-title").textContent = soup.title;
    $("#game-title").className = hasCover ? "sr-only" : "";
    $("#game-tags").textContent = (soup.tags || []).join(" · ") || "自定义";
    $("#game-tags").hidden = hasCover;

    var diffBtn = $("#game-diff");
    diffBtn.textContent = soup.difficulty;
    diffBtn.className = "cover-diff" + diffClass(soup.difficulty);
    $("#surface").textContent = soup.surface;

    var cover = $("#cover");
    cover.className = "cover" + (soup.cover ? "" : " placeholder");
    cover.style.backgroundImage = soup.cover ? "url('" + soup.cover + "')" : "";

    $("#log").innerHTML = "";
    $("#ask-input").value = "";
    $("#theory-text").value = "";
    $("#theory-btn").classList.remove("is-ready");
    renderChips();
    updateProgress();
    placeFacts();

    var tab = document.querySelector('.tab[data-view="game"]');
    tab.disabled = false;
    switchView("game");
    setTimeout(function () { $("#ask-input").focus(); }, 60);
  }

  function renderChips() {
    var box = $("#chips");
    box.innerHTML = "";
    CHIPS.forEach(function (q) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = q;
      b.addEventListener("click", function () { ask(q); });
      box.appendChild(b);
    });
  }

  /* ---------------- 对话 ---------------- */
  function addRow(kind, html, raw) {
    var log = $("#log");
    var row = document.createElement("div");
    if (raw) {
      row.className = "row";
      row.innerHTML = html;
    } else {
      row.className = "row " + kind;
      row.innerHTML = '<div class="bubble">' + html + "</div>";
    }
    log.appendChild(row);
    log.scrollTop = log.scrollHeight;
    return row;
  }

  function ask(text) {
    var q = String(text || "").trim();
    if (!q || !state.gm) return;
    if (state.over) { addRow("系统", '<div class="sys">本局已揭晓，点「换一题」再来。</div>', true); return; }

    addRow("me", esc(q));
    $("#ask-input").value = "";

    var result = state.gm.judge(q);
    var answer = esc(result.answer);
    var markup = '<span class="answer' + (result.key ? " key" : "") + '">' + answer + "</span>" +
      (result.key ? '<span class="key-tag">关键</span>' : "");

    setTimeout(function () {
      var row = addRow("gm", markup);
      if (result.hint) {
        // 不主动塞给玩家：留一个入口，想看才点开
        var link = document.createElement("button");
        link.type = "button";
        link.className = "hint-link";
        link.textContent = "要看方向提示吗";
        link.addEventListener("click", function () {
          var span = document.createElement("span");
          span.className = "answer soft";
          span.textContent = "可以往这儿想：" + result.hint;
          link.replaceWith(span);
          $("#log").scrollTop = $("#log").scrollHeight;
        });
        row.querySelector(".bubble").appendChild(link);
      }
      updateProgress();
      maybePromptTheory();
    }, 260);
  }

  function updateProgress() {
    var p = state.gm.progress();
    var pct = p.total ? Math.round((p.found / p.total) * 100) : 0;
    $("#progress-fill").style.width = pct + "%";
    $("#progress-text").textContent = "线索 " + p.found + "/" + p.total;
    renderFacts();
  }

  /* ---------------- 已确认清单 ----------------
     推理感的关键：玩家必须看得见自己攒下了什么。
     每条卡片只给脉络化短句，不给线索全文，否则等于提前报答案。 */
  function renderFacts() {
    if (!state.gm) return;
    var list = $("#facts-list");
    var facts = state.gm.facts();
    var p = state.gm.progress();
    var grew = facts.length > state.factCount;
    state.factCount = facts.length;

    list.innerHTML = "";
    facts.forEach(function (f, i) {
      var li = document.createElement("li");
      li.className = "fact" + (grew && i === facts.length - 1 ? " is-new" : "");
      li.innerHTML =
        '<span class="fact-no">' + (i + 1) + "</span>" +
        '<span class="fact-text">' + esc(f.short) + "</span>";
      list.appendChild(li);
    });

    $("#facts").hidden = facts.length === 0;
  }

  // 宽屏时清单独立成右栏；窄屏时收回汤面下方，别把对话区挤没。
  function placeFacts() {
    var facts = $("#facts");
    var board = document.querySelector(".board");
    var game = document.querySelector(".game");
    if (!facts || !board || !game) return;
    var wide = window.innerWidth >= 1180;
    document.body.classList.toggle("wide", wide);
    if (wide) {
      if (facts.parentNode !== game) game.appendChild(facts);
    } else if (facts.parentNode !== board) {
      board.insertBefore(facts, $("#log"));
    }
  }

  /* ---------------- 提示 / 揭晓 ---------------- */
  function hint() {
    if (!state.gm || state.over) return;
    var clue = state.gm.nextHint();
    if (!clue) {
      addRow("gm", '<span class="answer">方向都拿到了，试试把线索串成一段话说出来。</span>');
      state.nudged = true;
      $("#theory-btn").classList.add("is-ready");
      return;
    }
    addRow("gm", '<span class="answer key">【提示】</span> ' + esc(clue.text));
    updateProgress();
    maybePromptTheory();
  }

  // 线索集齐不再直接摊牌：给玩家一次「说出自己的答案」的机会，这才是推理的收口。
  function maybePromptTheory() {
    if (!state.gm || state.over || state.nudged) return;
    var p = state.gm.progress();
    if (p.total > 0 && p.found >= p.total) {
      state.nudged = true;
      addRow("系统", '<div class="sys">线索已集齐</div>', true);
      $("#theory-btn").classList.add("is-ready");
    }
  }

  /* ---------------- 提交推理 → 并排对照 ---------------- */
  function openTheory() {
    if (!state.gm || state.over) return;
    $("#theory-text").value = state.theory || "";
    $("#theory-overlay").hidden = false;
    setTimeout(function () { $("#theory-text").focus(); }, 50);
  }

  function submitTheory() {
    if (!state.gm || state.over) return;
    var text = $("#theory-text").value.trim();
    $("#theory-overlay").hidden = true;

    // 什么都没写就直接看汤底，不勉强。
    if (!text) {
      addRow("系统", '<div class="sys">没有写下推理 · 直接揭晓汤底</div>', true);
      reveal();
      return;
    }

    state.theory = text;
    state.over = true;
    var soup = state.gm.soup;
    var hits = state.gm.hitsIn(text);
    var matched = hits.filter(Boolean).length;

    $("#theory-echo").textContent = text;
    $("#bottom-text2").textContent = soup.bottom;

    var box = $("#compare-hits");
    box.innerHTML = "";
    soup.clues.forEach(function (c, i) {
      var li = document.createElement("li");
      li.className = hits[i] ? "hit" : "miss";
      li.innerHTML =
        '<i aria-hidden="true">' + (hits[i] ? "✓" : "○") + "</i>" +
        '<span class="hit-state">' + (hits[i] ? "提到" : "没提到") + "</span>" +
        '<span class="hit-text">' + esc(c.text) + "</span>";
      box.appendChild(li);
    });

    $("#compare-stats").textContent =
      "四条关键线索里，你的推理提到了 " + matched + " 条。本题共 " +
      state.gm.asked() + " 次提问。这是关键词命中统计，不是对错评分。";

    addRow("系统", '<div class="sys">已提交推理 · 命中 ' + matched + " / " + soup.clues.length + " 条关键点</div>", true);
    $("#compare-overlay").hidden = false;
  }

  function reveal(auto) {
    var isAuto = auto === true;
    // 揭晓过的局也能再点开看：按钮不再是一次性的，只是看完之后不能再继续提问
    if (!state.gm) return;
    state.over = true;
    var soup = state.gm.soup;
    var p = state.gm.progress();
    $("#bottom-text").textContent = soup.bottom;
    $("#modal-stats").textContent = isAuto
      ? "线索全部命中，汤底自动揭晓。本题共 " + state.gm.asked() + " 次提问。"
      : "本题共 " + state.gm.asked() + " 次提问，命中 " + p.found + "/" + p.total + " 条关键线索。";
    var img = $("#reveal-img");
    img.innerHTML = soup.reveal ? '<img src="' + esc(soup.reveal) + '" alt="汤底氛围图">' : "";
    $("#overlay").hidden = false;
  }

  /* ---------------- 导入 ---------------- */
  function importJSON() {
    var msg = $("#import-msg");
    var raw = $("#import-text").value.trim();
    msg.className = "msg";
    if (!raw) { msg.textContent = "先粘贴一段 JSON。"; msg.classList.add("err"); return; }

    var data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      msg.textContent = "JSON 解析失败：" + e.message;
      msg.classList.add("err");
      return;
    }

    var clues = data.key_clues || data.clues || [];
    if (!data.soup_surface || !data.soup_bottom || !clues.length) {
      msg.textContent = "缺字段：需要 soup_surface、soup_bottom、key_clues[].text";
      msg.classList.add("err");
      return;
    }

    var soup = {
      id: "imported-" + Date.now(),
      title: data.title || "导入的题",
      difficulty: data.difficulty || "清汤",
      tags: ["导入"],
      surface: data.soup_surface,
      bottom: data.soup_bottom,
      clues: clues.map(function (c) { return { text: c.text, keywords: c.keywords }; }),
      world: data.world || [],
      negatives: data.negatives || []
    };

    msg.textContent = "导入成功，已开局。";
    startGame(soup);
  }

  /* ---------------- 绑定 ---------------- */
  document.querySelectorAll(".tab").forEach(function (t) {
    t.addEventListener("click", function () {
      if (!t.disabled) switchView(t.dataset.view);
    });
  });

  $("#ask-form").addEventListener("submit", function (e) {
    e.preventDefault();
    ask($("#ask-input").value);
  });
  $("#hint-btn").addEventListener("click", hint);
  $("#game-diff").addEventListener("click", showDifficulty);
  $("#theory-btn").addEventListener("click", openTheory);
  $("#theory-submit").addEventListener("click", submitTheory);
  $("#theory-cancel").addEventListener("click", function () { $("#theory-overlay").hidden = true; });
  $("#reveal-btn").addEventListener("click", function () { reveal(false); });
  $("#back-btn").addEventListener("click", function () {
    $("#overlay").hidden = true;
    $("#compare-overlay").hidden = true;
    switchView("deck");
  });
  $("#close-modal").addEventListener("click", function () { $("#overlay").hidden = true; });
  $("#close-compare").addEventListener("click", function () { $("#compare-overlay").hidden = true; });
  $("#overlay").addEventListener("click", function (e) { if (e.target.id === "overlay") $("#overlay").hidden = true; });
  $("#compare-overlay").addEventListener("click", function (e) {
    if (e.target.id === "compare-overlay") $("#compare-overlay").hidden = true;
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    $("#overlay").hidden = true;
    $("#compare-overlay").hidden = true;
    $("#theory-overlay").hidden = true;
  });
  window.addEventListener("resize", placeFacts);
  $("#import-btn").addEventListener("click", importJSON);

  $("#search").addEventListener("input", function (e) {
    query = e.target.value;
    renderDeck();
  });
  $("#search").addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      query = "";
      e.target.value = "";
      renderDeck();
    }
  });
  $("#search-clear").addEventListener("click", function () {
    query = "";
    $("#search").value = "";
    renderDeck();
    $("#search").focus();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" && document.activeElement.tagName !== "INPUT") {
      e.preventDefault();
      switchView("deck");
      $("#search").focus();
    }
  });

  var params = new URLSearchParams(location.search);
  if (params.get("q")) query = params.get("q");

  renderDeck();

  // 深链：index.html?soup=night-store 直接开局；再加 &reveal=1 直接展示汤底
  if (params.get("import")) {
    var panel = $("#import-panel");
    if (panel) panel.hidden = false;
  }
  var deep = params.get("soup");
  if (deep) {
    var found = (window.SOUPS || []).filter(function (s) { return s.id === deep; })[0];
    if (found) {
      startGame(found);
      // ?ask=Q1|Q2… 调试用：开局后自动依次提问，方便截图/复现裁决
      var asks = (params.get("ask") || "").split("|").filter(Boolean);
      asks.forEach(function (q, i) {
        setTimeout(function () { ask(q); }, 400 + i * 700);
      });
      // ?theory=… 调试用：自动写一段推理并提交，方便截图/复现对照页
      var theory = params.get("theory");
      var delay = 400 + asks.length * 700;
      if (theory) {
        setTimeout(function () {
          $("#theory-text").value = theory;
          submitTheory();
        }, delay);
      } else if (params.get("reveal")) {
        setTimeout(function () { reveal(true); }, delay);
      }
    }
  } else if (params.get("view")) {
    switchView(params.get("view"));
  }
})();
