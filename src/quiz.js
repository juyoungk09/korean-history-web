import { GOVS, QUESTIONS } from "./data.js";
import { EVS, dnum, fmtDate, fmtShort, shuffle } from "./lib.js";

const HIDE_GOV = [];
const NAME_RE = /(이승만|장면|박정희|전두환|노태우|김영삼|김대중|노무현|이명박|박근혜|문재인|윤석열)( 정부| 내각)?/g;

function makeBank(i) {
  const Q = QUESTIONS[i];
  const order = shuffle(Q.c.map((_, k) => k));
  return {
    type: "mc", key: "b" + i, u: Q.u, tag: "개념·사료",
    text: Q.q, src: Q.src || "",
    choices: order.map((k) => Q.c[k]), answer: order.indexOf(Q.a), explain: Q.e + (Q.p ? ` (교과서 ${Q.p}쪽)` : ""),
  };
}

function makeYear(e) {
  const y = +e.y.slice(0, 4);
  const opts = new Set([y]);
  for (const o of shuffle([-1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -7, 7])) {
    if (opts.size >= 4) break;
    if (y + o >= 1940 && y + o <= 2025) opts.add(y + o);
  }
  const choices = shuffle([...opts]);
  return {
    type: "mc", key: "y" + e.id, u: e.u, tag: "연도 맞히기",
    text: `'${e.t}'이(가) 일어난 해는?`, src: "",
    choices: choices.map((v) => v + "년"), answer: choices.indexOf(y),
    explain: `${fmtDate(e.y)} — ${e.d || e.t}` + (e.p ? ` (교과서 ${e.p}쪽)` : ""),
  };
}

function makeGov(e) {
  const gi = GOVS.findIndex((g) => g.k === e.gov);
  const near = GOVS.map((g, i) => ({ k: g.k, dist: Math.abs(i - gi) + Math.random() * 1.5 }))
    .filter((g) => g.k !== e.gov && !HIDE_GOV.includes(g.k))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 3)
    .map((g) => g.k);
  const choices = shuffle([e.gov, ...near]);
  return {
    type: "mc", key: "g" + e.id, u: e.u, tag: "어느 정부 때?",
    text: "다음 사건이 있었던 시기는?",
    src: (e.t + (e.d ? "\n" + e.d : "")).replace(NAME_RE, "○○○$2"),
    choices, answer: choices.indexOf(e.gov),
    explain: `${fmtDate(e.y)} · ${e.gov}`,
  };
}

function makeOrder(pool) {
  for (let tries = 0; tries < 60; tries++) {
    const pick = [];
    for (const e of shuffle(pool)) {
      if (pick.every((p) => Math.abs(p.n - e.n) >= 100 && p.t !== e.t)) pick.push(e);
      if (pick.length === 4) break;
    }
    if (pick.length === 4)
      return {
        type: "order", key: "o" + pick.map((p) => p.id).sort((a, b) => a - b).join("-"), u: pick[0].u, tag: "순서 배열",
        text: "다음 사건을 일어난 순서대로 눌러 보세요.", src: "",
        items: pick.map((p) => ({ t: p.t, y: p.y })),
      };
  }
  return null;
}

/** 정답 순서 (items 인덱스 배열) */
export const orderAnswer = (q) => q.items.map((_, i) => i).sort((a, b) => dnum(q.items[a].y) - dnum(q.items[b].y));

export function answerText(q) {
  if (q.type === "order") return orderAnswer(q).map((k) => `${q.items[k].t}(${fmtShort(q.items[k].y)})`).join(" → ");
  return q.choices[q.answer];
}

export function reshuffle(q) {
  if (q.type === "order") return { ...q, items: shuffle(q.items) };
  const order = shuffle(q.choices.map((_, k) => k));
  return { ...q, choices: order.map((k) => q.choices[k]), answer: order.indexOf(q.answer) };
}

/** units: 단원 id 배열, type: mix|bank|year|order|gov */
export function buildQuiz(units, type, count) {
  const sel = new Set(units);
  const evs = EVS.filter((e) => sel.has(e.u) && !e.extra);
  const dated = evs.filter((e) => !e.nd); // nd: 날짜가 교과서에 없는 사건 → 연도·순서 문제 제외
  const keyEvs = dated.filter((e) => e.k);
  const bankIdx = shuffle(QUESTIONS.map((_, i) => i).filter((i) => sel.has(QUESTIONS[i].u)));
  const yearPool = shuffle(keyEvs.length >= 8 ? keyEvs : dated);
  const govPool = shuffle(evs.filter((e) => e.gov && (e.gov !== "미군정기" || e.k)));
  const out = [], used = new Set();
  const push = (q) => (q && !used.has(q.key) ? (used.add(q.key), out.push(q), true) : false);
  const gens = {
    bank: () => { while (bankIdx.length) if (push(makeBank(bankIdx.pop()))) return true; return false; },
    year: () => { while (yearPool.length) if (push(makeYear(yearPool.pop()))) return true; return false; },
    gov: () => { while (govPool.length) if (push(makeGov(govPool.pop()))) return true; return false; },
    order: () => { for (let i = 0; i < 5; i++) if (dated.length >= 4 && push(makeOrder(dated))) return true; return false; },
  };
  const seq = type === "mix" ? ["bank", "year", "bank", "order", "gov", "bank"] : [type];
  let i = 0, fails = 0;
  while (out.length < count && fails < seq.length * 3) {
    if (gens[seq[i++ % seq.length]]()) fails = 0;
    else fails++;
  }
  return type === "mix" ? shuffle(out) : out;
}
