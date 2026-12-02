/* Тест логики ЗОНК. Запуск: node tests/smoke.mjs */
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const ctx = vm.createContext({ console, localStorage, Date, Math, JSON, Set, Map, Object, Array });
vm.runInContext(fs.readFileSync(path.join(root, "js/data.js"), "utf8"), ctx, { filename: "data.js" });
vm.runInContext(fs.readFileSync(path.join(root, "js/game.js"), "utf8"), ctx, { filename: "game.js" });
const G = vm.runInContext("Game", ctx);
const D = vm.runInContext("DATA", ctx);

let ok = 0;
function check(cond, name) {
  if (!cond) { console.error(`  ✗ FAIL: ${name}`); process.exit(1); }
  ok++; console.log(`  ✓ ${name}`);
}

/* управление кубиками: очередь лиц */
const realRandom = Math.random;
let faceQueue = [];
const ZONK_CYCLE = [2, 3, 4, 6, 2, 3];   // без 1/5/троек — гарантированный зонк
let cycleI = 0;
Math.random = () => {
  if (faceQueue.length) return (faceQueue.shift() - 1) / 6 + 0.001;
  const f = ZONK_CYCLE[cycleI++ % ZONK_CYCLE.length];
  return (f - 1) / 6 + 0.001;
};
const rollFaces = (...faces) => { faceQueue.push(...faces); };

const S = G.load();
check(S.chips === D.START_CHIPS, "стартовые фишки");

/* ---- оценка комбинаций ---- */
check(G.scoreSet([1]) === 100, "единица = 100");
check(G.scoreSet([5]) === 50, "пятёрка = 50");
check(G.scoreSet([1, 1]) === 200, "две единицы = 200");
check(G.scoreSet([2, 2, 2]) === 200, "тройка двоек = 200");
check(G.scoreSet([1, 1, 1]) === 1000, "тройка единиц = 1000");
check(G.scoreSet([5, 5, 5]) === 500, "тройка пятёрок = 500");
check(G.scoreSet([4, 4, 4, 4]) === 800, "четвёрка = тройка × 2");
check(G.scoreSet([1, 1, 1, 1, 1, 1]) === 8000, "шестёрка единиц = 8000");
check(G.scoreSet([2, 2, 3, 3, 5, 5]) === 1000, "три пары = 1000");
check(G.scoreSet([3, 3, 3, 5, 5, 5]) === 2000, "две тройки = 2000");
check(G.scoreSet([1, 2, 3, 4, 5, 6]) === 1000, "стрит = 1000");
check(G.scoreSet([1, 2, 2, 2]) === 300, "единица + тройка = 300");
check(G.scoreSet([2, 2]) === -1, "две двойки — не комбинация");
check(G.scoreSet([2, 3, 4, 6]) === -1, "мусор — не комбинация");
check(G.scoreSet([5, 5]) === 100, "две пятёрки = 100 (по 50)");

/* ---- hasCombo / autoSelect ---- */
check(G.hasCombo([2, 3, 4]) === false, "hasCombo: мусор = нет");
check(G.hasCombo([2, 2, 2, 4]) === true, "hasCombo: тройка = есть");
check(G.hasCombo([2, 2, 3, 3, 4, 4]) === true, "hasCombo: три пары = есть");
check(G.hasCombo([1, 2, 3, 4, 6, 6]) === true, "hasCombo: единица = есть");
const asel = G.autoSelect([2, 2, 2, 3, 5]);
check(asel.length === 4 && !asel.includes(3), "autoSelect: берёт тройку и пятёрку, мусор нет");

/* ---- практика: зонк ---- */
check(G.startPractice()[0] === true, "старт практики");
rollFaces(2, 3, 4, 6, 2, 3);
let [okr, inf] = G.doRoll();
check(okr && inf.zonk === true, "зонт-бросок распознан");
let sess = G.state().session;
check(sess.results.length === 1 && sess.results[0].zonk === true, "зонк записан в результаты");
check(sess.round === 2 && sess.total === 0 && sess.phase === "roll", "раунд после зонка = 2");

/* ---- практика: оставить + банк ---- */
rollFaces(1, 5, 2, 2, 2, 3);
G.doRoll();
sess = G.state().session;
check(sess.phase === "select", "после броска — фаза select");
let [okk, ik] = G.doKeep([0, 1, 2, 3, 4]);   // 1+5+тройка = 350
check(okk && ik.score === 350 && sess.roundScore === 350, "оставили комбинацию на 350");
check(sess.pool.length === 1, "в пуле осталась 1 кость");
[okk] = G.doKeep([0]);
check(!okk, "нельзя оставить без броска");

/* ---- минимальный порог банка ---- */
G.state().session.roundScore = 200;
let okb;
[okb] = G.doBank();
check(!okb, "банкинг < 300 отклонён");
G.state().session.roundScore = 300;
[okb, inf] = G.doBank();
check(okb && inf.got === 300 && G.state().session.total === 300, "банкинг 300 прошёл");
check(G.state().session.round === 3, "переход к раунду 3");

/* ---- призовой бросок (все 6 собраны) ---- */
rollFaces(1, 5, 2, 2, 2, 5);
G.doRoll();
[okk, ik] = G.doKeep([0, 1, 2, 3, 4, 5]);   // всё очковое
check(okk && ik.hot === true, "призовой бросок при сборе всех 6");
check(G.state().session.pool.length === 6, "пул снова 6 костей");

/* ---- стрит: несгораемые ---- */
rollFaces(1, 2, 3, 4, 5, 6);
G.doRoll();
[okk, ik] = G.doKeep([0, 1, 2, 3, 4, 5]);
check(okk && ik.straight === true, "стрит засчитан");
sess = G.state().session;
check(sess.safe === 1000, "несгораемые = 1000");
/* зонк — несгораемые спасают */
rollFaces(2, 3, 4, 6, 2, 3);
[, inf] = G.doRoll();
check(inf.zonk && G.state().session.total >= 1000, "после зонка несгораемые в банке");
check(G.state().session.safe === 0, "несгораемые обнулились в новом раунде");

/* ---- три зонка подряд → штраф ---- */
sess = G.state().session;
sess.roundScore = 0;
sess.zonkStreak = 0;
sess.total = 1500;
rollFaces(2, 3, 4, 6, 2, 3); G.doRoll();
rollFaces(2, 3, 4, 6, 2, 3); G.doRoll();
rollFaces(2, 3, 4, 6, 2, 3); G.doRoll();
sess = G.state().session;
check(S.stats.zonks >= 5, "зонки считаются");
check(sess.zonkStreak === 0, "после третьего зонка серия сброшена");
check(sess.total === 500, "штраф −1000 применён (1500 → 500)");

/* ---- закрытие незавершённой партии невозможно, завершённой — можно ---- */
S.session.phase = "done";
S.session.result = { kind: "practice", total: 0 };
check(G.closeSession() === false && !S.session, "закрытие завершённой партии");

/* ---- РИСК ---- */
S.chips = 1000;
let [okr2, wr] = G.startRisk("easy");
check(okr2 && S.chips === 900 && S.session.mode === "risk", "риск: ставка 100 списана");
S.session.total = 700;
S.session.roundScore = 350;
S.session.phase = "roll";
[okb, inf] = G.doBank();
check(okb && inf.done && S.session.result.win === true, "риск: цель взята досрочно");
check(S.chips === 900 + 150, "риск: выплата ставка×1.5");
G.closeSession();
/* провал риска: 3 банка по 300 (итог 900 < 1000), затем зонки до конца */
S.chips = 1000;
G.startRisk("easy");
for (let i = 0; i < 10; i++) {
  if (S.session.result) break;
  if (S.session.round <= 3) {
    S.session.roundScore = 300;
    S.session.phase = "roll";
    G.doBank();
  } else {
    rollFaces(2, 3, 4, 6, 2, 3);
    G.doRoll();
  }
}
check(S.session && S.session.result && S.session.result.win === false, "риск: цель не взята → провал");
check(S.chips === 900, "риск: ставка потеряна");
G.closeSession();

/* ---- ДУЭЛЬ ---- */
S.chips = 1000;
let [okd] = G.startDuel("rookie");
check(okd && S.chips === 1000 - Math.round(150 * 1.05), "дуэль: вход списан (×1.05)");
for (let i = 0; i < 10; i++) {
  if (S.session.result) break;
  S.session.roundScore = 300;
  S.session.phase = "roll";
  G.doBank();
}
check(S.session.phase === "done" && S.session.result.kind === "duel", "дуэль: 10 раундов сыграны");
check(S.session.bot.rounds.length === 10, "бот доиграл все 10 раундов");
check(S.session.result.win === true, "дуэль: победа при большем счёте");
check(S.chips === 1000 - 158 + Math.round(158 * 2 * 0.95), "дуэль: выигрыш стола");
G.closeSession();

/* ---- ТУРНИР ---- */
let [okt] = G.startTournament();
check(okt, "турнир: старт разрешён");
for (let i = 0; i < 10; i++) {
  if (S.session.result) break;
  S.session.roundScore = 3500;
  S.session.phase = "roll";
  G.doBank();
}
check(S.session.result.kind === "tournament" && S.session.result.medal.id === "gold",
  "турнир: 3500×10 → золото");
check(S.session.result.prize === 2000, "турнир: приз золота 2000");
G.closeSession();
[okt] = G.startTournament();
check(!okt, "турнир: повтор в тот же день запрещён");

/* ---- бонусы ---- */
S.chips = 0;
let [okday, dm] = G.dailyClaim();
check(okday && S.chips > 0, "ежедневные фишки");
[okday] = G.dailyClaim();
check(!okday, "раз в день");
let [okp] = G.applyPromo("ZONK");
check(okp && S.usedPromos.includes("zonk"), "промокод");
[okp] = G.applyPromo("zonk");
check(!okp, "промокод одноразовый");

/* ---- лента и топ ---- */
check(typeof G.feedLine() === "string" && G.feedLine().includes("b"), "лента");
const top = G.topList();
check(top.length === 10 && top.some((r) => r.you), "топ с игроком");

/* ---- сейв ---- */
const json = G.exportSave();
store.clear();
check(G.importSave(json) === true, "импорт сейва");
check(G.load().chips === S.chips, "сейв пережил перезагрузку");
G.reset();
check(G.state().chips === D.START_CHIPS, "сброс");

Math.random = realRandom;
console.log(`\n🎉 ВСЁ ОК: ${ok} проверок пройдено.`);
