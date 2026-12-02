/* DOM-тест ЗОНК (jsdom): реальный рендер, клики, полная партия.
   Запуск: node tests/dom.mjs */
import fs from "fs";
import path from "path";
import { JSDOM } from "jsdom";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

const dom = new JSDOM(html, { url: "https://zonk.test/", runScripts: "dangerously", pretendToBeVisual: true });
const { window } = dom;
for (const f of ["js/data.js", "js/game.js", "js/ui.js"]) {
  const s = window.document.createElement("script");
  s.textContent = fs.readFileSync(path.join(root, f), "utf8");
  window.document.body.appendChild(s);
}

let ok = 0;
function check(cond, name) {
  if (!cond) { console.error(`  ✗ FAIL: ${name}`); process.exit(1); }
  ok++; console.log(`  ✓ ${name}`);
}
const G = () => window.eval("Game");
const $ = (sel) => window.document.querySelector(sel);
const $$ = (sel) => [...window.document.querySelectorAll(sel)];
const click = (el) => el && el.dispatchEvent(new window.Event("click", { bubbles: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await wait(60);
window.__FAST = true;

/* ---- стартовый рендер ---- */
check($("#content").innerHTML.includes("Тренировка"), "меню отрендерилось");
check($$(".mode-card").length === 4, "4 карточки режимов");
check($$("#nav button").length === 4, "4 пункта навигации");
check($("#tb-chips").textContent.includes("1"), "фишки в топбаре");
check($("#feed-track").textContent.length > 10, "лента заполнена");

/* ---- экраны ---- */
click($$("#nav button").find((b) => b.dataset.arg === "help"));
check(/правил/i.test($("#content").innerHTML), "экран правил");
click($$("#nav button").find((b) => b.dataset.arg === "top"));
check($("#content").innerHTML.includes("Топ") && $("#content").innerHTML.includes("(ты)"), "экран топа");
click($$("#nav button").find((b) => b.dataset.arg === "profile"));
check($("#content").innerHTML.includes("Сменить ник"), "профиль");
click($$("#nav button").find((b) => b.dataset.arg === "menu"));

/* ---- риск: выбор уровня ---- */
click($('[data-act="go"][data-arg="risk"]'));
check($("#content").innerHTML.includes("Риск-игра"), "экран выбора риска");
check($$('[data-act="startRisk"]').length === 4, "4 уровня риска");

/* ---- полная партия в практике ---- */
click($$('[data-act="go"]').find((b) => b.dataset.arg === "menu") || $('[data-act="go"][data-arg="menu"]'));
click($('[data-act="startPractice"]'));
check($("#content").innerHTML.includes("1/10"), "экран стола, раунд 1/10");
check($("#roll-btn"), "кнопка броска");

async function playOut(maxSteps = 400) {
  for (let i = 0; i < maxSteps; i++) {
    const sess = G().state().session;
    if (!sess || sess.phase === "done") return true;
    if ($("#keep-btn")) {
      click($('[data-act="max"]'));          // выбрать все очковые
      if (!$("#keep-btn").disabled) click($("#keep-btn"));
    } else if ($('[data-act="bank"]')) {
      click($('[data-act="bank"]'));
    } else if ($("#roll-btn")) {
      click($("#roll-btn"));
    }
    await wait(1);
  }
  console.error("  ⚠ playOut не завершился, фаза:",
    G().state().session && G().state().session.phase);
  return false;
}

let done = await playOut();
check(done, "практика доиграна до конца");
check(/Тренировка окончена/.test($("#content").innerHTML), "экран результата");
check(G().state().session.result.kind === "practice", "результат практики");
click($('[data-act="close"]'));
await wait(20);
check(!G().state().session && $("#content").innerHTML.includes("Тренировка"), "возврат в меню");

/* ---- дуэль через UI ---- */
click($('[data-act="go"][data-arg="duel"]'));
check($("#content").innerHTML.includes("Дуэль"), "экран дуэлей");
click($('[data-act="startDuel"][data-arg="rookie"]'));
await wait(20);
check(G().state().session && G().state().session.mode === "duel", "дуэль стартовала");
check($(".score-box.foe"), "бокс счётчика соперника");
done = await playOut();
check(done && G().state().session.result.kind === "duel", "дуэль доиграна");
check(/ПОБЕДА|ПОРАЖЕНИЕ|НИЧЬЯ/.test($("#content").innerHTML), "результат дуэли");
click($('[data-act="close"]'));
await wait(20);

/* ---- турнир через UI ---- */
click($('[data-act="startTourn"]'));
await wait(20);
check(G().state().session && G().state().session.mode === "tournament", "турнир стартовал");
done = await playOut();
check(done && G().state().session.result.kind === "tournament", "турнир доигран");
click($('[data-act="close"]'));
await wait(20);

/* ---- промокод ---- */
window.prompt = () => "dice";
click($('[data-act="promo"]'));
await wait(20);
check(G().state().usedPromos.includes("dice"), "промокод активирован");

/* ---- сейв ---- */
const save = window.localStorage.getItem("zonk_save_v1");
check(save && JSON.parse(save).name, "сейв в localStorage");

console.log(`\n🎉 DOM-тест: ${ok} проверок пройдено.`);
process.exit(0);
