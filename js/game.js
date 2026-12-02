/* ЗОНК — игровая логика (кубико-покер / фаркл) */
"use strict";

const Game = (function () {
  const KEY = "zonk_save_v1";
  let S = null;

  const now = () => Date.now() / 1000;
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const pick = (arr) => arr[rnd(0, arr.length - 1)];

  function def() {
    return {
      v: 1, name: "Игрок", chips: DATA.START_CHIPS,
      stats: { games: 0, wins: 0, losses: 0, bestRound: 0, bestTotal: 0,
               zonks: 0, tournWins: 0, streak: 0 },
      lastDaily: "", dailyStreak: 0,
      usedPromos: [],
      lastTourn: "",            // день последнего турнира
      session: null,            // активная партия (восстановление после F5)
      history: [],              // последние партии
      created: now(),
    };
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  }
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) {}
    if (raw) {
      try {
        const p = JSON.parse(raw);
        S = Object.assign(def(), p);
        S.stats = Object.assign(def().stats, p.stats || {});
      } catch (e) { S = def(); }
    } else S = def();
    save();
    return S;
  }
  function reset() { S = def(); save(); return S; }
  const exportSave = () => JSON.stringify(S);
  function importSave(json) {
    try {
      const p = JSON.parse(json);
      if (typeof p !== "object" || typeof p.chips !== "number") return false;
      S = Object.assign(def(), p);
      S.stats = Object.assign(def().stats, p.stats || {});
      save(); return true;
    } catch (e) { return false; }
  }
  const state = () => S;

  /* ================= оценка костей ================= */
  function countsOf(dice) {
    const c = {};
    for (const d of dice) c[d] = (c[d] || 0) + 1;
    return c;
  }

  /* ценность одного «комбо-набора» (все кости набора должны покрыться) */
  function comboValue(sub) {
    const n = sub.length;
    if (!n) return 0;
    const c = countsOf(sub);
    const faces = Object.keys(c);
    if (n === 6 && faces.length === 6) return DATA.STRAIGHT;          // стрит 1-6
    if (faces.length === 1) {
      const f = +faces[0];
      if (n >= 3) {
        const triple = f === 1 ? 1000 : f * 100;
        return triple * Math.pow(2, n - 3);                           // 4→×2, 5→×4, 6→×8
      }
      if (n === 2) return f === 1 ? 200 : f === 5 ? 100 : 0;
      return f === 1 ? 100 : f === 5 ? 50 : 0;
    }
    if (n === 6 && faces.length === 3 && faces.every((f) => c[f] === 2)) return 1000; // 3 пары
    if (n === 6 && faces.length === 2 && faces.every((f) => c[f] === 3)) return 2000; // 2 тройки
    return 0;
  }

  /* максимальный счёт при полном покрытии набора; -1 — покрытие невозможно */
  function scoreSet(dice) {
    const n = dice.length;
    if (!n) return -1;
    const FULL = (1 << n) - 1;
    const best = new Array(FULL + 1).fill(-1);
    best[0] = 0;
    for (let mask = 1; mask <= FULL; mask++) {
      for (let s = mask; s; s = (s - 1) & mask) {
        const vals = [];
        for (let i = 0; i < n; i++) if (s >> i & 1) vals.push(dice[i]);
        const v = comboValue(vals);
        if (v > 0 && best[mask ^ s] >= 0) best[mask] = Math.max(best[mask], best[mask ^ s] + v);
      }
    }
    return best[FULL];
  }

  /* есть ли хоть одно выигрышное сочетание среди костей */
  function hasCombo(dice) {
    if (!dice.length) return false;
    const c = countsOf(dice);
    if (dice.length === 6) {
      const faces = Object.keys(c);
      if (faces.length === 6) return true;                              // стрит
      if (faces.length === 3 && faces.every((f) => c[f] === 2)) return true; // 3 пары
      if (faces.length === 2 && faces.every((f) => c[f] === 3)) return true; // 2 тройки
    }
    return dice.some((d) => d === 1 || d === 5 || c[d] >= 3);
  }

  /* индексы «автовыбора» — все очковые кости */
  function autoSelect(dice) {
    const n = dice.length;
    if (n === 6) {
      const c = countsOf(dice);
      const faces = Object.keys(c);
      if (faces.length === 6) return [0, 1, 2, 3, 4, 5];
      if (faces.length === 3 && faces.every((f) => c[f] === 2)) return [0, 1, 2, 3, 4, 5];
      if (faces.length === 2 && faces.every((f) => c[f] === 3)) return [0, 1, 2, 3, 4, 5];
    }
    const c = countsOf(dice);
    return dice.map((d, i) => (d === 1 || d === 5 || c[d] >= 3 ? i : -1)).filter((i) => i >= 0);
  }

  /* ================= партия ================= */
  function newRound(sess) {
    sess.roundScore = 0;
    sess.safe = 0;
    sess.straightUsed = false;
    sess.pool = [null, null, null, null, null, null];
    sess.rolled = [];
    sess.tray = [];
    sess.phase = "roll";       // roll → select → (keep) → roll …
    sess.msg = "";
  }

  function baseSession(mode, extra) {
    const sess = Object.assign({
      mode, round: 1, total: 0, roundScore: 0, safe: 0,
      straightUsed: false, pool: [], rolled: [],
      phase: "roll", msg: "", zonkStreak: 0,
      results: [], bot: null, result: null,
      started: now(),
    }, extra || {});
    newRound(sess);
    return sess;
  }

  function startPractice() {
    if (S.session) return [false, "Сначала закончи текущую партию."];
    S.session = baseSession("practice");
    save();
    return [true, ""];
  }

  function startRisk(riskId) {
    if (S.session) return [false, "Сначала закончи текущую партию."];
    const r = DATA.RISK.find((x) => x.id === riskId);
    if (!r) return [false, "Нет такого уровня риска."];
    if (S.chips < r.stake) return [false, `Нужно ${r.stake} фишек (есть ${S.chips}).`];
    S.chips -= r.stake;
    S.session = baseSession("risk", { riskId, stake: r.stake, target: r.target, mult: r.mult });
    save();
    return [true, ""];
  }

  function startDuel(foeId) {
    if (S.session) return [false, "Сначала закончи текущую партию."];
    const f = DATA.DUEL[foeId];
    if (!f) return [false, "Нет такого соперника."];
    const fee = Math.round(f.fee * DATA.RAKE);
    if (S.chips < fee) return [false, `Нужно ${fee} фишек на вход.`];
    S.chips -= fee;
    S.session = baseSession("duel", {
      foeId, fee, bot: { total: 0, rounds: [], name: f.name, emoji: f.emoji },
    });
    save();
    return [true, ""];
  }

  function startTournament() {
    if (S.session) return [false, "Сначала закончи текущую партию."];
    const t = todayStr();
    if (S.lastTourn === t) return [false, "Турнир — раз в день. Приходи завтра!"];
    S.session = baseSession("tournament");
    save();
    return [true, ""];
  }

  /* бросок оставшихся костей */
  function doRoll() {
    const sess = S.session;
    if (!sess || sess.phase !== "roll") return [false, "Сейчас не время бросать."];
    const vals = sess.pool.map(() => rnd(1, 6));
    sess.rolled = vals;
    if (!hasCombo(vals)) {
      // ЗОНК!
      const lost = sess.roundScore - sess.safe;
      S.stats.zonks += 1;
      sess.zonkStreak += 1;
      sess.total += sess.safe;                 // несгораемые переживают зонк
      let penalty = 0;
      if (sess.zonkStreak >= 3) {
        penalty = DATA.ZONK_STREAK_PENALTY;
        sess.total = Math.max(0, sess.total - penalty);
        sess.zonkStreak = 0;
      }
      sess.results.push({ round: sess.round, score: sess.safe, zonk: true });
      if (sess.safe > 0) S.stats.bestRound = Math.max(S.stats.bestRound, sess.safe);
      let done = false;
      if (!checkRiskTarget()) done = advanceRound();
      if (!done) {
        sess.msg = penalty ? "ЗОНК! Три раза подряд — штраф −1000" : "ЗОНК! Очки раунда сгорели";
        sess.flash = true;
      }
      save();
      return [true, { zonk: true, penalty, lost, safe: sess.safe, done }];
    }
    sess.phase = "select";
    sess.msg = "";
    save();
    return [true, { zonk: false, values: vals }];
  }

  /* оставить выбранные кости */
  function doKeep(indices) {
    const sess = S.session;
    if (!sess || sess.phase !== "select") return [false, "Сначала брось кости."];
    const sel = [...new Set(indices)].filter((i) => i >= 0 && i < sess.rolled.length);
    if (!sel.length) return [false, "Выбери хотя бы одну очковую кость."];
    const vals = sel.map((i) => sess.rolled[i]);
    const sc = scoreSet(vals);
    if (sc <= 0) return [false, "Из выбранных костей не составляется комбинация."];

    let straight = false;
    if (vals.length === 6 && comboValue(vals) === DATA.STRAIGHT && !sess.straightUsed) {
      sess.straightUsed = true;
      sess.safe += DATA.STRAIGHT;              // несгораемые 1000 (1 раз за раунд)
      straight = true;
    }
    sess.roundScore += sc;

    // убираем выбранные кости из пула
    const left = sess.pool.length - sel.length;
    if (left <= 0) {
      // ПРИЗОВОЙ БРОСОК — все 6 костей собраны
      sess.pool = [null, null, null, null, null, null];
      sess.msg = "🎁 ПРИЗОВОЙ БРОСОК! Все 6 костей собраны";
    } else {
      sess.pool = new Array(left).fill(null);
      sess.msg = "";
    }
    sess.tray = (sess.tray || []).concat(vals);
    sess.rolled = [];
    sess.phase = "roll";
    if (sess.roundScore > S.stats.bestRound) S.stats.bestRound = sess.roundScore;
    save();
    return [true, { score: sc, straight, hot: left <= 0, roundScore: sess.roundScore, done: false }];
  }

  /* «в банк» — забрать очки раунда */
  function doBank() {
    const sess = S.session;
    if (!sess || sess.phase !== "roll") return [false, "Нечего забирать."];
    if (sess.roundScore < DATA.MIN_BANK)
      return [false, `Минимум для банка — ${DATA.MIN_BANK} очков.`];
    const got = sess.roundScore;
    sess.total += got;
    sess.zonkStreak = 0;
    sess.results.push({ round: sess.round, score: got, zonk: false });
    sess.msg = "";
    const riskDone = checkRiskTarget();
    const done = sess.result ? true : advanceRound();
    save();
    return [true, { got, total: sess.total, done, riskDone }];
  }

  function checkRiskTarget() {
    const sess = S.session;
    if (!sess || sess.mode !== "risk" || sess.result) return false;
    if (sess.total >= sess.target) {
      settle("win");
      return true;
    }
    return false;
  }

  /* переход к следующему раунду; возвращает true, если партия закончена */
  function advanceRound() {
    const sess = S.session;
    sess.round += 1;
    if (sess.round > DATA.ROUNDS) {
      if (sess.mode === "duel" && sess.bot.rounds.length < DATA.ROUNDS) botPlayRound();
      settle(null);
      return true;
    }
    // дуэль: соперник играет свой раунд
    if (sess.mode === "duel") botPlayRound();
    newRound(sess);
    return false;
  }

  /* ---- бот для дуэли ---- */
  function bestKeepIdx(dice) {
    const n = dice.length;
    let best = -1, bestI = [];
    for (let mask = 1; mask < (1 << n); mask++) {
      const idx = [], vals = [];
      for (let i = 0; i < n; i++) if (mask >> i & 1) { idx.push(i); vals.push(dice[i]); }
      const v = scoreSet(vals);
      if (v > best) { best = v; bestI = idx; }
    }
    return best > 0 ? bestI : [];
  }

  function botPlayRound() {
    const sess = S.session;
    const f = DATA.DUEL[sess.foeId];
    let total = 0, diceCount = 6, guard = 0;
    while (guard++ < 50) {
      const vals = Array.from({ length: diceCount }, () => rnd(1, 6));
      if (!hasCombo(vals)) break;                       // зонк бота
      const keep = bestKeepIdx(vals);
      total += scoreSet(keep.map((i) => vals[i]));
      diceCount -= keep.length;
      if (diceCount === 0) diceCount = 6;               // призовой бросок
      // политика банка
      if (total >= f.bankAt) {
        const courage = f.skill;                         // выше skill → чаще держит
        if (total >= f.bankAt * 2 || Math.random() > courage * 0.55) break;
      }
    }
    sess.bot.total += total;
    sess.bot.rounds.push(total);
    return total;
  }

  /* ---- завершение партии ---- */
  function settle(forceWin) {
    const sess = S.session;
    let result = null;

    if (sess.mode === "risk") {
      const win = forceWin === true || sess.total >= sess.target;
      if (win) {
        const prize = Math.round(sess.stake * sess.mult);
        S.chips += prize;
        result = { kind: "risk", win: true, prize, total: sess.total,
                   target: sess.target, stake: sess.stake };
        S.stats.wins += 1;
      } else {
        result = { kind: "risk", win: false, prize: 0, total: sess.total,
                   target: sess.target, stake: sess.stake };
        S.stats.losses += 1;
      }
    } else if (sess.mode === "duel") {
      // догоняем раунды бота (если игрок закончил раньше — бот доиграл в advanceRound)
      const my = sess.total, foe = sess.bot.total;
      if (my > foe) {
        const prize = Math.round(sess.fee * 2 * 0.95);
        S.chips += prize;
        result = { kind: "duel", win: true, prize, my, foe, foeName: sess.bot.name };
        S.stats.wins += 1;
      } else if (my < foe) {
        result = { kind: "duel", win: false, prize: 0, my, foe, foeName: sess.bot.name };
        S.stats.losses += 1;
      } else {
        S.chips += sess.fee;                            // ничья — возврат
        result = { kind: "duel", win: null, prize: sess.fee, my, foe,
                   foeName: sess.bot.name, refund: true };
      }
    } else if (sess.mode === "tournament") {
      const t = todayStr();
      S.lastTourn = t;
      let medal = null;
      for (const m of DATA.TOURNAMENT) if (sess.total >= m.target) medal = m;
      const prize = medal ? medal.prize : 0;
      if (prize) { S.chips += prize; S.stats.tournWins += 1; }
      result = { kind: "tournament", medal, prize, total: sess.total };
    } else {
      result = { kind: "practice", total: sess.total };
    }

    S.stats.games += 1;
    S.stats.bestTotal = Math.max(S.stats.bestTotal, sess.total);
    S.history.unshift({ mode: sess.mode, total: sess.total,
                        foe: sess.foeId || null, at: now(),
                        win: result.win === undefined ? null : result.win });
    S.history = S.history.slice(0, 10);
    sess.result = result;
    sess.phase = "done";
  }

  function closeSession() {
    if (S.session && S.session.phase === "done") { S.session = null; save(); }
    return !!S.session;
  }

  /* ================= бонусы ================= */
  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function dailyClaim() {
    const t = todayStr();
    if (S.lastDaily === t) return [false, "Фишки за сегодня уже получены. Завтра — снова!"];
    const y = new Date(Date.now() - 86400000);
    const yStr = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
    S.dailyStreak = (S.lastDaily === yStr) ? S.dailyStreak + 1 : 1;
    const money = DATA.DAILY[(S.dailyStreak - 1) % 7];
    S.chips += money;
    S.lastDaily = t;
    return [true, `🎁 Серия ${S.dailyStreak} дн.: <b>+${money} фишек</b>`];
  }

  function applyPromo(code) {
    code = String(code || "").trim().toLowerCase();
    const p = DATA.PROMOS[code];
    if (!p) return [false, "Промокод не найден."];
    if (S.usedPromos.includes(code)) return [false, "Этот промокод уже активирован."];
    S.usedPromos.push(code);
    S.chips += p;
    return [true, `✅ Промокод <b>${code}</b>: +${p} фишек`];
  }

  /* ================= лента и топ ================= */
  function feedLine() {
    const who = pick(DATA.NPC_FEED);
    const v = pick([0, 0, 150, 300, 300, 500, 800, 1000, 1200, 2000]);
    const ev = pick(DATA.FEED_EVENTS);
    return ev(who, v);
  }

  function lcg(seed) {
    let s = seed % 2147483647; if (s <= 0) s += 2147483646;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  }
  function topList() {
    const seed = Math.floor(Date.now() / 86400000);
    const rand = lcg(seed * 31 + 7);
    const rows = DATA.NPC_FEED.slice(0, 9).map((name) => ({
      name, best: Math.floor(2000 + rand() * 12000), tourna: Math.floor(rand() * 4),
    }));
    rows.push({ name: S.name + " (ты)", best: S.stats.bestTotal,
                tourna: S.stats.tournWins, you: true });
    rows.sort((a, b) => b.best - a.best);
    const idx = rows.findIndex((r) => r.you);
    if (idx >= 10) return rows.slice(0, 9).concat([rows[idx]]);
    return rows.slice(0, 10);
  }

  return {
    state, load, save, reset, exportSave, importSave,
    comboValue, scoreSet, hasCombo, autoSelect,
    startPractice, startRisk, startDuel, startTournament,
    doRoll, doKeep, doBank, closeSession,
    dailyClaim, applyPromo, feedLine, topList, todayStr,
    now: () => now(),
  };
})();
