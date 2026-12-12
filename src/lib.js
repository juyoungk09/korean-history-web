import { useEffect, useState } from "react";
import { EVENTS, GOVS, UNITS } from "./data.js";

export const shuffle = (a) => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export const dnum = (s) => {
  const [y, m = 0, d = 0] = s.split(".").map(Number);
  return y * 10000 + m * 100 + d;
};
export const fmtDate = (s) => {
  const [y, m, d] = s.split(".");
  return y + "년" + (m ? ` ${+m}월` : "") + (d ? ` ${+d}일` : "");
};
export const fmtShort = (s) => {
  const [y, m, d] = s.split(".");
  return y + (m ? `. ${+m}.` : "") + (d ? ` ${+d}.` : "");
};
export const unitName = (id) => UNITS.find((u) => u.id === id)?.name ?? "";
export const unitCode = (id) => UNITS.find((u) => u.id === id)?.code ?? "";

function govOf(ev) {
  if (ev.noGov) return null;
  if (ev.g) return ev.g;
  if (ev.side === "북" || ev.side === "국제") return null;
  const n = dnum(ev.y);
  let g = null;
  for (const G of GOVS) if (n >= dnum(G.from)) g = G.k;
  return g;
}

/** 정부·정렬 키를 붙인 사건 목록 (시간순) */
export const EVS = EVENTS.map((e, id) => ({ ...e, id, gov: govOf(e), n: dnum(e.y), side: e.side || "남" })).sort(
  (a, b) => a.n - b.n
);

/** localStorage와 동기화되는 state */
export function useStored(key, init) {
  const [v, setV] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? init : JSON.parse(raw);
    } catch {
      return init;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {}
  }, [key, v]);
  return [v, setV];
}
