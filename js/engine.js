/* 离线裁决引擎：把玩家问题与「关键线索关键词」做匹配，输出四选一 + 【关键】。
   它只是演示用的规则引擎，不是真正的语义理解；正式主持请回到 DSH 用 turtle-soup-gm Skill。 */

(function () {
  "use strict";

  var PUNCT = /[\s，。、；;：:！!？?“”"'‘’（）()《》…—\-]/g;
  var SPOILER = /(答案|汤底|真相|结局|直接告诉|什么故事|原委|谜底)/;
  var NEG_PREFIX = /^(他|她|它|这件事|那个|这个)?(不是|没有)/;
  // 口语里的虚词，匹配前先抹掉，别让「那张纸」和「纸」被当成不同的东西
  var FILLER = /[吗呢啊吧嘛呀哦的了着过]/g;

  function normalize(text) {
    return String(text || "").replace(PUNCT, "").toLowerCase();
  }

  function stripFill(norm) {
    return norm.replace(FILLER, "");
  }

  // 一个字都不差最好；差一个字（最底层 / 最底下）也算，玩家不该为措辞买单。
  function nearMatch(word, text) {
    var w = normalize(word);
    if (!w) return false;
    if (text.indexOf(w) !== -1) return true;
    if (w.length < 3) return false;
    for (var i = 0; i <= text.length - w.length; i++) {
      var diff = 0;
      for (var j = 0; j < w.length; j++) {
        if (text[i + j] !== w[j]) { diff++; if (diff > 1) break; }
      }
      if (diff <= 1) return true;
    }
    return false;
  }

  // 语义宽松兜底：问句与该线索正文共享三个以上二字词，也算擦到了这条线索。
  function grams(s) {
    var set = Object.create(null);
    for (var i = 0; i < s.length - 1; i++) set[s.substr(i, 2)] = 1;
    return set;
  }

  function sharedGrams(a, b) {
    var n = 0;
    for (var k in a) { if (b[k]) n++; }
    return n;
  }


  // 脉络化短句：只露前半句。既用于方向提示，也用于「已确认」卡片——
  // 直接摊开线索全文等于提前报答案，玩家就没事可做了。
  function fragment(text) {
    var s = String(text || "");
    var m = s.match(/^(.{2,}?)[，,。；;、]/);
    if (m) return m[1] + "……";
    return s.length > 14 ? s.slice(0, 12) + "……" : s;
  }

  function clueKeywords(clue) {
    if (Array.isArray(clue.keywords) && clue.keywords.length) return clue.keywords;
    // 导入的 JSON 没有 keywords 时：按标点切段，取长度 >= 2 的片段兜底
    return String(clue.text || "")
      .split(/[，。、；;：:\s（）()“”"]+/)
      .filter(function (s) { return s.length >= 2; })
      .slice(0, 6);
  }

  function createGM(raw) {
    var soup = {
      id: raw.id || "imported-" + Date.now(),
      title: raw.title || "未命名",
      difficulty: raw.difficulty || "清汤",
      tags: raw.tags || [],
      cover: raw.cover || "",
      reveal: raw.reveal || "",
      surface: raw.surface || "",
      bottom: raw.bottom || "",
      clues: (raw.clues || []).map(function (c) {
        return {
          text: c.text || "",
          keywords: clueKeywords(c),
          near: Array.isArray(c.near) ? c.near : []
        };
      }),
      world: raw.world || [],
      negatives: raw.negatives || []
    };

    var revealed = {};       // clueIndex -> true（已命中，计入进度）
    var softGiven = {};      // clueIndex -> true（已给过方向提示）
    var asked = 0;

    // 方向提示：只露线索的前半句，把关键信息遮住，避免一条提示等于直接给答案。
    function softHint(clue) {
      return fragment(clue.text);
    }

    function score(norm) {
      var plain = stripFill(norm);
      var qg = grams(plain);
      var best = { hits: 0, near: 0, index: -1, matched: [] };
      soup.clues.forEach(function (clue, i) {
        var matched = clue.keywords.filter(function (k) {
          return k && (nearMatch(k, norm) || nearMatch(k, plain));
        });
        // 问句和线索正文用词相近，也算擦到：共享二字词按 3 个折 1 条，最多折 1 条
        var shared = sharedGrams(qg, grams(stripFill(normalize(clue.text))));
        var weight = matched.length + (matched.length < 2 && shared >= 3 ? 1 : 0);
        // 方向词：玩家还没说中关键词，但方向是对的（家人、走失、寻人、生病…）。
        // 这一层只用来避免「方向明明对了却回无关」，不计入线索进度。
        var near = (clue.near || []).filter(function (k) {
          return k && (nearMatch(k, norm) || nearMatch(k, plain));
        }).length;
        if (weight > best.hits || (weight === best.hits && near > best.near)) {
          best = { hits: weight, near: near, index: i, matched: matched, shared: shared };
        }
      });
      return best;
    }

    function judge(question) {
      asked += 1;
      var norm = normalize(question);
      if (!norm) return { answer: "无关。", key: false, clue: -1 };

      if (SPOILER.test(norm)) {
        return { answer: "你需要自己进行猜测。", key: false, clue: -1, refusal: true };
      }

      var best = score(norm);
      var plain = stripFill(norm);
      // 世界观词/禁忌词只在原句里找：抹掉「的」会把「这家店的员工」黏成「店员」
      var negHit = soup.negatives.some(function (k) { return nearMatch(k, norm); });
      var worldHit = soup.world.some(function (k) { return nearMatch(k, norm); });
      var negativePhrasing = NEG_PREFIX.test(question.trim());

      // 1) 命中禁忌方向 → 不是（玩家自己用了否定句式时除外，如“他不是在偷东西吧”）
      if (negHit && !negativePhrasing) return { answer: "不是。", key: false, clue: -1 };

      // 2) 命中两条以上线索关键词，或「关键词 + 方向词」都到位 → 是（首次命中追加【关键】）
      if (best.hits >= 2 || (best.hits === 1 && best.near >= 1)) {
        var fresh = !revealed[best.index];
        revealed[best.index] = true;
        return {
          answer: "是。",
          key: fresh,
          clue: best.index
        };
      }

      // 3) 只擦到一条线索关键词 → 是又不是，并在首次触及该线索时给一条方向提示
      if (best.hits === 1) {
        var softFresh = !revealed[best.index] && !softGiven[best.index];
        if (!revealed[best.index]) softGiven[best.index] = true;
        return {
          answer: "是又不是。",
          key: false,
          clue: best.index,
          hint: softFresh ? softHint(soup.clues[best.index]) : ""
        };
      }

      // 4) 只命中方向词 → 方向对了但没问准，回「是又不是」而不是「无关」，并给一条方向提示
      if (best.near >= 1) {
        var nearFresh = !revealed[best.index] && !softGiven[best.index];
        if (!revealed[best.index]) softGiven[best.index] = true;
        return {
          answer: "是又不是。",
          key: false,
          clue: best.index,
          near: true,
          hint: nearFresh ? softHint(soup.clues[best.index]) : ""
        };
      }

      // 5) 命中世界观词 → 是
      if (worldHit) return { answer: "是。", key: false, clue: -1 };

      return { answer: "无关。", key: false, clue: -1 };
    }

    return {
      soup: soup,
      judge: judge,
      asked: function () { return asked; },
      progress: function () {
        var n = Object.keys(revealed).length;
        return { found: n, total: soup.clues.length };
      },
      revealedClues: function () {
        return soup.clues.filter(function (_, i) { return revealed[i]; });
      },
      // 已确认清单：按命中顺序给出「脉络化短句」，不返回全文。
      facts: function () {
        var out = [];
        soup.clues.forEach(function (c, i) {
          if (revealed[i]) out.push({ index: i, short: fragment(c.text), full: c.text });
        });
        return out;
      },
      // 玩家自制推理里提到了哪些关键点（关键词是否出现，客观、可解释）。
      hitsIn: function (text) {
        var norm = normalize(text);
        var plain = stripFill(norm);
        return soup.clues.map(function (c) {
          return c.keywords.some(function (k) {
            return k && (nearMatch(k, norm) || nearMatch(k, plain));
          });
        });
      },
      nextHint: function () {
        for (var i = 0; i < soup.clues.length; i++) {
          if (!revealed[i]) { revealed[i] = true; return soup.clues[i]; }
        }
        return null;
      },
      revealAll: function () {
        soup.clues.forEach(function (_, i) { revealed[i] = true; });
      }
    };
  }

  window.SoupEngine = { createGM: createGM, normalize: normalize };
})();
