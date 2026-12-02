/* ЗОНК — интерфейс, анимации, партии */
"use strict";

const UI = (function () {
  const $ = (id) => document.getElementById(id);
  let screen = { name: "menu", arg: null };
  let sel = new Set();          // выбранные кости в фазе select
  let rolling = false;
  let freshRoll = false;        // подсветить «поп» только что брошенные кости

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Math.floor(n).toLocaleString("ru-RU").replace(/\u00A0/g, " ");

  /* ================= звук ================= */
  let AC = null;
  function blip(freq = 600, dur = 0.05, vol = 0.03) {
    if (window.__FAST) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = "square"; o.frequency.value = freq;
      o.connect(g); g.connect(AC.destination);
      g.gain.value = vol;
      o.start(); o.stop(AC.currentTime + dur);
    } catch (e) { /* без звука */ }
  }
  function clatter() {
    if (window.__FAST) return;
    for (let i = 0; i < 5; i++) setTimeout(() => blip(400 + Math.random() * 500, 0.04, 0.025), i * 55);
  }
  function fanfare(win) {
    if (window.__FAST) return;
    const seq = win ? [523, 659, 784, 1046] : [440, 349, 262];
    seq.forEach((f, i) => setTimeout(() => blip(f, 0.14, 0.05), i * 130));
  }

  function toast(html, cls = "") {
    const el = document.createElement("div");
    el.className = "toast " + cls;
    el.innerHTML = html;
    $("toasts").appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .4s"; }, 3400);
    setTimeout(() => el.remove(), 3900);
  }

  /* ================= топбар / лента ================= */
  function topbar() {
    const S = Game.state();
    $("tb-name").textContent = `🧑 ${S.name}`;
    $("tb-chips").textContent = `🪙 ${fmt(S.chips)}`;
    $("tb-stats").textContent = `🏆 ${S.stats.wins}-${S.stats.losses}`;
  }
  function feedTick() {
    const lines = [];
    for (let i = 0; i < 5; i++) lines.push(Game.feedLine());
    $("feed-track").innerHTML = lines.join(" &nbsp;•&nbsp; ");
  }

  const BANNERS = { menu: "hero", risk: "risk", duel: "arena", game: "arena",
                    top: "arena", profile: "hero", help: "hero" };
  function banner() { $("banner").src = `assets/img/${BANNERS[screen.name] || "hero"}.png`; }

  /* ================= навигация ================= */
  const NAV = [
    ["menu", "🎲", "Меню"], ["top", "🏆", "Топ"],
    ["profile", "🧑", "Профиль"], ["help", "❓", "Помощь"],
  ];
  function nav() {
    $("nav").innerHTML = NAV.map(([id, ico, label]) =>
      `<button data-act="go" data-arg="${id}" class="${screen.name === id ? "on" : ""}">
        <span class="ico">${ico}</span>${label}</button>`).join("");
  }
  function go(name, arg = null) {
    screen = { name, arg };
    render();
  }

  /* ================= кости ================= */
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  function dieHtml(v, cls = "", attrs = "") {
    if (v == null || v === 0) return `<div class="die ghost ${cls}" ${attrs}></div>`;
    const set = new Set(PIPS[v] || []);
    let cells = "";
    for (let i = 0; i < 9; i++) cells += set.has(i) ? `<span class="pip${v === 1 ? " r" : ""}"></span>` : "";
    return `<div class="die ${cls}" ${attrs}>${cells}</div>`;
  }

  /* ================= экраны ================= */
  const screens = {};

  screens.menu = () => {
    const S = Game.state();
    const tournDone = S.lastTourn === Game.todayStr();
    return `
      <div class="mode-grid">
        <div class="mode-card" data-act="startPractice">
          <span class="ico">🎲</span><h3>Тренировка</h3>
          <div class="muted">10 раундов без ставки. Учись не зонкаться.</div>
        </div>
        <div class="mode-card" data-act="go" data-arg="risk">
          <span class="ico">🎯</span><h3>Риск</h3>
          <div class="muted">Ставка + цель: набери за 10 раундов и забери множитель.</div>
        </div>
        <div class="mode-card" data-act="go" data-arg="duel">
          <span class="ico">⚔️</span><h3>Дуэль</h3>
          <div class="muted">10 раундов против бота. Победитель забирает стол.</div>
        </div>
        <div class="mode-card" data-act="startTourn" ${tournDone ? 'style="opacity:.5"' : ""}>
          <span class="ico">🏆</span><h3>Турнир${tournDone ? " ✓" : ""}</h3>
          <div class="muted">${tournDone ? "Сегодня уже сыгран. Завтра — снова!" : "Раз в день. Бронза/Серебро/Золото → приз."}</div>
        </div>
      </div>

      <div class="card">
        <div class="row"><span>🎁 Ежедневные фишки</span>
          <button class="btn sm gold" data-act="daily">Забрать</button></div>
        <div class="row" style="margin-top:6px"><span>🎟 Промокод</span>
          <button class="btn sm cyan" data-act="promo">Ввести</button></div>
        <div class="hr"></div>
        <div class="muted">Баланс: <b class="gold">${fmt(S.chips)} 🪙</b> · Лучший результат: <b>${fmt(S.stats.bestTotal)}</b> · Зонков: ${S.stats.zonks}</div>
      </div>

      <div class="card">
        <h3>⚡ Правила за 30 секунд</h3>
        <div class="muted">
          Бросай 6 костей, снимай очковые (единицы — 100, пятёрки — 50, тройки и выше).
          Очки раунда копятся: набери <b>300+</b> и забери их в банк — или рискуй дальше.
          Не выпало ни одной комбинации — <b>ЗОНК</b>, и всё за раунд сгорает.
          Собери все 6 костей — призовой бросок! Стрит 1-6 даёт <b>1000 несгораемых</b>.
        </div>
        <button class="btn big" data-act="go" data-arg="help">❓ Полные правила</button>
      </div>`;
  };

  screens.risk = () => {
    const S = Game.state();
    let html = `<h2>🎯 Риск-игра</h2><div class="card muted">
      За <b>10 раундов</b> набери цель. Успел — забираешь ставку × множитель. Не успел — ставка сгорает.</div>`;
    for (const r of DATA.RISK) {
      const ok = S.chips >= r.stake;
      html += `<div class="card"><div class="row">
        <span><b>${esc(r.name)}</b><br>
          <span class="muted">Цель: <b class="gold">${fmt(r.target)}</b> очков за 10 раундов</span></span>
        <span style="text-align:right">
          <b>🪙 ${fmt(r.stake)}</b><br>
          <span class="gold">×${r.mult} → ${fmt(Math.round(r.stake * r.mult))}</span></span>
      </div>
      <button class="btn ${ok ? "gold" : ""} big" data-act="startRisk" data-arg="${r.id}" ${ok ? "" : "disabled"}>
        ${ok ? `Начать (ставка ${fmt(r.stake)})` : `Не хватает фишек`}</button></div>`;
    }
    return html + `<button class="btn big" data-act="go" data-arg="menu">⬅️ Назад</button>`;
  };

  screens.duel = () => {
    const S = Game.state();
    let html = `<h2>⚔️ Дуэль</h2><div class="card muted">
      Вы по <b>10 раундов</b>. У кого больше итог — тот забирает стол (вход ×1.05, комиссия 5%). Ничья — возврат.</div>`;
    for (const [id, f] of Object.entries(DATA.DUEL)) {
      const fee = Math.round(f.fee * DATA.RAKE);
      const ok = S.chips >= fee;
      html += `<div class="card"><div class="row">
        <span><b>${f.emoji} ${esc(f.name)}</b> <span class="tag">${f.title}</span><br>
          <span class="muted">Банк за раунд: ~${f.bankAt} · характер: ${f.skill > 0.6 ? "агрессивный" : f.skill > 0.4 ? "уверенный" : "осторожный"}</span></span>
        <b class="gold">🪙 ${fmt(fee)}</b>
      </div>
      <button class="btn ${ok ? "red" : ""} big" data-act="startDuel" data-arg="${id}" ${ok ? "" : "disabled"}>
        ${ok ? `В бой (${fmt(fee)} 🪙)` : "Не хватает фишек"}</button></div>`;
    }
    return html + `<button class="btn big" data-act="go" data-arg="menu">⬅️ Назад</button>`;
  };

  /* ---------- игровой стол ---------- */
  screens.game = () => {
    const S = Game.state();
    const sess = S.session;
    if (!sess) { screen = { name: "menu", arg: null }; return screens.menu(); }

    if (sess.phase === "done") return resultHtml(sess);

    const modeName = { practice: "🎲 Тренировка", risk: "🎯 Риск",
                       duel: "⚔️ Дуэль", tournament: "🏆 Турнир" }[sess.mode];
    let extraBox = "";
    if (sess.mode === "risk")
      extraBox = `<div class="score-box"><div class="lbl">Цель</div><div class="val">${fmt(sess.target)}</div></div>`;
    if (sess.mode === "duel")
      extraBox = `<div class="score-box foe"><div class="lbl">${sess.bot.emoji} Соперник</div><div class="val">${fmt(sess.bot.total)}</div></div>`;
    if (sess.mode === "tournament") {
      const next = DATA.TOURNAMENT.find((m) => sess.total < m.target);
      extraBox = `<div class="score-box"><div class="lbl">${next ? next.emoji + " " + next.name : "🥇 Золото"}</div><div class="val">${next ? fmt(next.target) : "✓"}</div></div>`;
    }

    /* --- фазы --- */
    let feltInner = "";
    const nDice = sess.pool.length;

    if (sess.phase === "select") {
      feltInner = `
        <div class="hint">${sess.msg || "Выбери кости с комбинацией и нажми «Оставить»"}</div>
        <div class="dice-area" id="dice">
          ${sess.rolled.map((v, i) =>
            dieHtml(v, (sel.has(i) ? "sel " : "") + (freshRoll ? "pop" : ""),
              `data-act="toggle" data-arg="${i}"`)).join("")}
        </div>
        <div style="text-align:center">
          <button class="btn green big" id="keep-btn" data-act="keep" ${sel.size ? "" : "disabled"}>
            ✅ Оставить${sel.size ? ` (+${previewScore()})` : ""}</button>
          <button class="btn cyan" data-act="max">⚡ Взять максимум</button>
        </div>`;
    } else {
      /* фаза roll */
      const canBank = sess.roundScore >= DATA.MIN_BANK;
      feltInner = `
        <div class="hint">${sess.msg || (nDice === 6 && sess.tray.length === 0
          ? "Брось кости!" : `Осталось костей: ${nDice}. Бросай или забирай очки.`)}</div>
        <div class="dice-area" id="dice">
          ${sess.phase === "roll" && sess.rolled.length
            ? sess.rolled.map((v) => dieHtml(v, "", "")).join("")
            : Array.from({ length: nDice }, () => dieHtml(null)).join("")}
        </div>
        <div class="tray">${(sess.tray || []).slice(-12).map((v) => dieHtml(v)).join("") || '<span class="muted">взятые кости</span>'}</div>
        <div style="text-align:center">
          <button class="btn gold big" data-act="roll" id="roll-btn">
            🎲 ${sess.tray.length === 0 && sess.roundScore === 0 ? "Бросить 6 костей"
                : sess.msg.includes("ПРИЗОВОЙ") ? "🎁 Призовой бросок" : `Бросить ${nDice} кост.`}</button>
          ${canBank ? `<button class="btn green" data-act="bank">🏦 В банк (+${fmt(sess.roundScore)})</button>` : ""}
        </div>`;
    }

    /* --- история раундов --- */
    const pips = sess.results.map((r) => {
      let cls = r.zonk ? "zonk" : "win";
      if (sess.mode === "duel" && !r.zonk) {
        const b = sess.bot.rounds[r.round - 1];
        cls = b == null ? "win" : r.score > b ? "win" : r.score < b ? "lose" : "tie";
      }
      return `<span class="pipdot ${cls}" title="Раунд ${r.round}: ${r.score}"></span>`;
    }).join("");
    const botLine = sess.mode === "duel" && sess.bot.rounds.length
      ? `<div class="bot-line">${sess.bot.emoji} ${esc(sess.bot.name)}: последний раунд <b>+${fmt(sess.bot.rounds[sess.bot.rounds.length - 1])}</b> · итог <b>${fmt(sess.bot.total)}</b></div>`
      : "";

    return `
      <div class="table-head">
        <div class="score-boxes">
          <div class="score-box"><div class="lbl">Итог</div><div class="val">${fmt(sess.total)}</div></div>
          <div class="score-box round"><div class="lbl">Раунд</div><div class="val">${fmt(sess.roundScore)}</div></div>
          ${extraBox}
        </div>
        <div class="score-box"><div class="lbl">Раунд</div><div class="val">${Math.min(sess.round, DATA.ROUNDS)}/${DATA.ROUNDS}</div></div>
      </div>

      <div class="felt" id="felt">${feltInner}</div>
      ${botLine}
      <div class="pips">${pips}${Array.from({ length: DATA.ROUNDS - sess.results.length },
        () => `<span class="pipdot"></span>`).join("")}</div>
      <div class="hint">${modeName}${sess.safe ? ` · несгораемых: ${fmt(sess.safe)}` : ""}${
        sess.zonkStreak ? ` · зонков подряд: ${sess.zonkStreak}/3` : ""}</div>

      <div class="card"><h3>📖 Комбинации</h3>
        <table class="combo-table">${DATA.COMBOS.map((c) =>
          `<tr><td>${c.name}${c.note ? ` <span class="muted">(${c.note})</span>` : ""}</td><td>${c.pts}</td></tr>`).join("")}
        </table>
      </div>`;
  };

  function previewScore() {
    const sess = Game.state().session;
    if (!sess || !sel.size) return 0;
    const vals = [...sel].map((i) => sess.rolled[i]);
    const v = Game.scoreSet(vals);
    return v > 0 ? v : 0;
  }

  function resultHtml(sess) {
    const r = sess.result;
    let head, cls = "", body = "";

    if (r.kind === "risk") {
      cls = r.win ? "win" : "lose";
      head = r.win ? "🎯 ЦЕЛЬ ВЗЯТА!" : "💀 ЦЕЛЬ НЕ ВЗЯТА";
      body = `<div class="muted">Итог: <b>${fmt(r.total)}</b> из ${fmt(r.target)}</div>
        <div class="prize">${r.win ? `+${fmt(r.prize)} 🪙` : `−${fmt(r.stake)} 🪙`}</div>`;
    } else if (r.kind === "duel") {
      cls = r.win === true ? "win" : r.win === false ? "lose" : "";
      head = r.win === true ? "🏆 ПОБЕДА!" : r.win === false ? "💀 ПОРАЖЕНИЕ" : "🤝 НИЧЬЯ";
      body = `<div class="muted">Ты: <b class="gold">${fmt(r.my)}</b> vs ${esc(r.foeName)}: <b class="bad" style="color:var(--red)">${fmt(r.foe)}</b></div>
        <div class="prize">${r.win === true ? `+${fmt(r.prize)} 🪙` : r.win === null ? `возврат ${fmt(r.prize)} 🪙` : "стол достался сопернику"}</div>`;
      const foe = Object.values(DATA.DUEL).find((f) => f.name === r.foeName);
      if (foe) body += `<div class="muted">"${esc(r.win === true ? pickArr(foe.tauntLose) : pickArr(foe.tauntWin))}"</div>`;
    } else if (r.kind === "tournament") {
      cls = r.medal ? "win" : "";
      head = r.medal ? `${r.medal.emoji} ${r.medal.name.toUpperCase()}!` : "🏅 Мимо медалей";
      body = `<div class="muted">Итог: <b>${fmt(r.total)}</b></div>
        <div class="prize">${r.prize ? `+${fmt(r.prize)} 🪙` : "приза нет — цели: 3000 / 6000 / 10000"}</div>
        <div class="muted">Турнир раз в день. Завтра — новый шанс!</div>`;
    } else {
      head = "🎲 Тренировка окончена";
      body = `<div class="muted">Итоговый счёт: <b class="gold">${fmt(r.total)}</b></div>
        <div class="muted">Теперь в бой за фишки!</div>`;
    }

    return `<div class="result ${cls}">
        <h2>${head}</h2>${body}
        <div class="muted" style="margin-top:8px">Раунды: ${sess.results.map((x) =>
          (x.zonk ? "☠" : fmt(x.score))).join(" · ")}</div>
      </div>
      <button class="btn gold big" data-act="close">🎲 В меню</button>`;
  }
  function pickArr(a) { return a[Math.floor(Math.random() * a.length)]; }

  /* ---------- топ ---------- */
  screens.top = () => {
    const rows = Game.topList();
    const medals = ["🥇", "🥈", "🥉"];
    let html = `<div class="card"><h2>🏆 Топ результатов</h2>
      <div class="muted">Лучшие счёты за 10 раундов. Соперники обновляются ежедневно.</div></div>
      <div class="card">`;
    rows.forEach((r, i) => {
      html += `<div class="row" style="padding:5px 0;${r.you ? "color:var(--blue)" : ""}">
        <span>${medals[i] || (i + 1) + "."} ${esc(r.name)}${r.tourna ? ` <span class="muted">🏆×${r.tourna}</span>` : ""}</span>
        <b>${fmt(r.best)}</b></div>`;
    });
    html += `</div><div class="card"><h3>Твоя статистика</h3>
      <div class="muted">🎲 Партий: ${S().stats.games} · 🏆 ${S().stats.wins}-${S().stats.losses} ·
      ☠ зонков: ${S().stats.zonks} · лучший раунд: ${fmt(S().stats.bestRound)}</div>
      <div class="muted">👑 Турнирных побед: ${S().stats.tournWins} · рекорд: ${fmt(S().stats.bestTotal)}</div></div>`;
    return html;
  };
  function S() { return Game.state(); }

  /* ---------- профиль ---------- */
  screens.profile = () => {
    const st = Game.state();
    let html = `<div class="card">
      <div class="big">🧑 ${esc(st.name)}</div>
      <div class="muted">🪙 ${fmt(st.chips)} · 🎲 партий: ${st.stats.games} · 🏆 ${st.stats.wins}-${st.stats.losses}</div>
      <div class="muted">🏆 Рекорд: ${fmt(st.stats.bestTotal)} · лучший раунд: ${fmt(st.stats.bestRound)} · ☠ зонков: ${st.stats.zonks}</div>
      <div class="muted">📅 Серия дней: ${st.dailyStreak} · 👑 Турниров: ${st.stats.tournWins}</div>
      <div class="hr"></div><div class="muted">Последние партии:</div>`;
    if (!st.history.length) html += `<div class="muted">Пока пусто — брось кости!</div>`;
    for (const h of st.history.slice(0, 6)) {
      const mark = h.win === null ? "🤝" : h.win === true ? "🏆" : h.win === false ? "💀" : "🎲";
      const mode = { practice: "тренировка", risk: "риск", duel: "дуэль", tournament: "турнир" }[h.mode];
      html += `<div class="muted" style="padding:3px 0">${mark} ${mode} — ${fmt(h.total)}</div>`;
    }
    html += `</div>
      <button class="btn cyan big" data-act="go" data-arg="menu">🎲 К играм</button>
      <div class="card">
        <button class="btn" data-act="rename">✏️ Сменить ник</button>
        <button class="btn" data-act="export">💾 Экспорт</button>
        <button class="btn" data-act="import">📥 Импорт</button>
        <button class="btn red" data-act="reset">🗑 Сброс</button>
      </div>`;
    return html;
  };

  screens.help = () => `<div class="card"><h2>❓ Правила ЗОНКА</h2>
      <ul style="list-style:none;line-height:1.7">
        <li>🎲 В раунде <b>6 костей</b>, бросков — пока не решишь остановиться.</li>
        <li>✅ После броска оставь хотя бы одну очковую кость: <b>1 = 100</b>, <b>5 = 50</b>, тройки и выше.</li>
        <li>🏦 Набрал за раунд <b>300+</b> — можешь забрать очки в банк. Меньше 300 — продолжай рисковать.</li>
        <li>☠ В броске нет ни одной комбинации — <b>ЗОНК</b>: очки раунда сгорают. Три зонка подряд — штраф <b>−1000</b>.</li>
        <li>🎁 Собрал все 6 костей — <b>призовой бросок</b>, кости возвращаются.</li>
        <li>🔥 Стрит <b>1-2-3-4-5-6</b> — <b>1000 несгораемых</b> (один раз за раунд, переживают зонк).</li>
        <li>🎯 <b>Риск</b>: цель за 10 раундов → ставка × множитель.</li>
        <li>⚔️ <b>Дуэль</b>: 10 раундов каждый, больше итог — забираешь стол (−5% комиссия).</li>
        <li>🏆 <b>Турнир</b>: раз в день, призы за 3000 / 6000 / 10000.</li>
      </ul></div>
      <div class="card"><h3>🎚 Шкала комбинаций</h3>
        <table class="combo-table">${DATA.COMBOS.map((c) =>
          `<tr><td>${c.name}${c.note ? ` <span class="muted">(${c.note})</span>` : ""}</td><td>${c.pts}</td></tr>`).join("")}
        </table></div>
      <div class="card"><h3>🎟 Промокоды</h3>
        <div class="muted">zonk · dice · farkle · combo · lucky · pro<br>
        Ввод: Меню → Ввести промокод.</div></div>
      <div class="card muted">ЗОНК · 2026 · одиночная браузерная версия. Фишки не выводятся.</div>`;

  /* ================= действия ================= */
  const actions = {
    go: (arg) => go(arg),

    startPractice: () => {
      const [ok, why] = Game.startPractice();
      if (!ok) return toast(esc(why), "bad");
      sel.clear(); go("game");
    },
    startRisk: (arg) => {
      const [ok, why] = Game.startRisk(arg);
      if (!ok) return toast(esc(why), "bad");
      toast("🎯 Ставка принята. Набери цель!", "gold");
      sel.clear(); go("game");
    },
    startDuel: (arg) => {
      const [ok, why] = Game.startDuel(arg);
      if (!ok) return toast(esc(why), "bad");
      toast("⚔️ Стол занят. Играем до 10 раундов!", "gold");
      sel.clear(); go("game");
    },
    startTourn: () => {
      const [ok, why] = Game.startTournament();
      if (!ok) return toast(esc(why), "bad");
      toast("🏆 Турнир 시작ан! Цели: 3000 / 6000 / 10000", "gold");
      sel.clear(); go("game");
    },

    roll: () => {
      if (rolling) return;
      rolling = true;
      clatter();
      const [ok, info] = Game.doRoll();
      rolling = false;
      if (!ok) return toast(esc(info), "bad");
      sel.clear();
      if (info.zonk) {
        const felt = $("felt");
        if (felt) felt.classList.add("zonk-flash");
        blip(160, 0.3, 0.06);
        toast(`☠ <b>ЗОНК!</b> ${info.safe ? `Несгораемые ${fmt(info.safe)} спасли.` : "Очки раунда сгорели."}${
          info.penalty ? " Три зонка подряд: −1000!" : ""}`, "bad");
        if (info.done) fanfare(false);
        freshRoll = false;
      } else { blip(700, 0.07, 0.04); freshRoll = true; }
      render();
    },
    toggle: (arg) => {
      const i = Number(arg);
      if (sel.has(i)) sel.delete(i); else sel.add(i);
      render();
    },
    max: () => {
      const sess = Game.state().session;
      if (!sess) return;
      sel = new Set(Game.autoSelect(sess.rolled));
      render();
    },
    keep: () => {
      const [ok, info] = Game.doKeep([...sel]);
      if (!ok) return toast(esc(info), "bad");
      sel.clear();
      toast(`+<b>${fmt(info.score)}</b> очков${info.straight ? " · 🔥 стрит +1000 несгораемых!" : ""}${info.hot ? " · 🎁 ПРИЗОВОЙ БРОСОК!" : ""}`,
        info.hot || info.straight ? "gold" : "");
      blip(880, 0.09, 0.04);
      render();
    },
    bank: () => {
      const [ok, info] = Game.doBank();
      if (!ok) return toast(esc(info), "bad");
      toast(`🏦 В банк: <b>+${fmt(info.got)}</b> (итог ${fmt(info.total)})`, "gold");
      fanfare(true);
      render();
    },
    close: () => {
      Game.closeSession();
      sel.clear();
      go("menu");
    },

    daily: () => {
      const [ok, msg] = Game.dailyClaim();
      toast(msg, ok ? "gold" : "bad");
      Game.save(); topbar(); render();
    },
    promo: () => {
      const code = prompt("Промокод:");
      if (!code) return;
      const [ok, msg] = Game.applyPromo(code);
      toast(msg, ok ? "gold" : "bad");
      Game.save(); topbar(); render();
    },
    rename: () => {
      const name = prompt("Новый ник:", Game.state().name);
      if (!name) return;
      Game.state().name = name.trim().slice(0, 18) || "Игрок";
      Game.save(); topbar(); render();
    },
    export: () => {
      const json = Game.exportSave();
      try {
        const blob = new Blob([json], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "zonk-save.json";
        a.click();
        URL.revokeObjectURL(a.href);
        toast("💾 Сохранение скачано!", "gold");
      } catch (e) {
        toast("console.log(Game.exportSave())", "bad");
      }
    },
    import: () => {
      const json = prompt("Вставь сохранение:");
      if (!json) return;
      if (Game.importSave(json)) { toast("✅ Загружено!", "gold"); go("menu"); }
      else toast("❌ Ошибка формата", "bad");
    },
    reset: () => {
      if (!confirm("Сбросить ВЕСЬ прогресс?")) return;
      if (prompt('Введи "СБРОС":') !== "СБРОС") return;
      Game.reset();
      sel.clear();
      toast("🗑 Сброшено.", "bad");
      go("menu");
    },
  };

  /* ================= рендер ================= */
  function render() {
    const st = Game.state();
    if (st.session && screen.name !== "game") screen = { name: "game", arg: null };
    const fn = screens[screen.name] || screens.menu;
    $("content").innerHTML = fn();
    freshRoll = false;
    banner();
    nav();
    topbar();
    // подсветка зонка на felt
    const felt = $("felt");
    if (felt && st.session && st.session.flash) {
      felt.classList.add("zonk-flash");
      st.session.flash = false;
    }
  }

  function init() {
    Game.load();
    document.body.addEventListener("click", (e) => {
      const el = e.target.closest("[data-act]");
      if (!el || el.disabled) return;
      const act = el.dataset.act, arg = el.dataset.arg;
      if (actions[act]) { e.preventDefault(); actions[act](arg); }
    });
    feedTick();
    setInterval(feedTick, 7000);
    render();
    setInterval(() => Game.save(), 30000);
    window.addEventListener("beforeunload", () => Game.save());
    if (!localStorage.getItem("zonk_seen")) {
      localStorage.setItem("zonk_seen", "1");
      setTimeout(() => toast(`🎲 Добро пожаловать в <b>ЗОНК</b>! Промокод <b>zonk</b> → 500 фишек`, "gold"), 400);
    }
  }

  return { init, render, toast, go };
})();

document.addEventListener("DOMContentLoaded", UI.init);
