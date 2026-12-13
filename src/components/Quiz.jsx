import { useCallback, useEffect, useRef, useState } from "react";
import { EVENTS, QUESTIONS, UNITS } from "../data.js";
import { QUESTIONS2 } from "../questions2.js";
import { fmtDate, fmtShort, shuffle, unitCode } from "../lib.js";
import { buildQuiz, orderAnswer, reshuffle } from "../quiz.js";

const ALL = UNITS.map((u) => u.id);
const TYPES = [
  ["mix", "섞어서"],
  ["bank", "개념·사료 문제"],
  ["bank2", "추가 문제"],
  ["between", "사이 사건"],
  ["year", "연도 맞히기"],
  ["order", "순서 배열"],
  ["gov", "어느 정부 때?"],
];
const COUNTS = [10, 20, 30];

function Seg({ options, value, onChange, wrap }) {
  return (
    <div className={"seg" + (wrap ? " wrap" : "")}>
      {options.map(([v, l]) => (
        <button key={v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/* ───────── 설정 화면 ───────── */
function Setup({ units, setUnits, type, setType, count, setCount, onStart, stat }) {
  const all = units.length === ALL.length;
  const toggle = (id) => {
    if (all) return setUnits([id]);
    const next = units.includes(id) ? units.filter((x) => x !== id) : [...units, id].sort();
    setUnits(next.length ? next : ALL);
  };
  return (
    <div className="card setup">
      <h2>퀴즈 설정</h2>
      <div className="field">
        <label>범위</label>
        <div className="chips">
          <button className={all ? "on" : ""} onClick={() => setUnits(ALL)}>
            전체
          </button>
          {UNITS.map((u) => (
            <button key={u.id} className={!all && units.includes(u.id) ? "on" : ""} onClick={() => toggle(u.id)}>
              {u.id}. {u.name}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>유형</label>
        <Seg options={TYPES} value={type} onChange={setType} wrap />
      </div>
      <div className="field">
        <label>문항 수</label>
        <Seg options={COUNTS.map((c) => [c, String(c)])} value={count} onChange={setCount} />
      </div>
      <button className="primary big" onClick={onStart}>
        시작하기
      </button>
      <p className="hint">
        {stat.total
          ? `지금까지 ${stat.total}문제를 풀었고 정답률은 ${Math.round((stat.ok / stat.total) * 100)}%입니다.`
          : `개념·사료 ${QUESTIONS.length}문항, 추가 문제 ${QUESTIONS2.length}문항 + 연대기 ${EVENTS.length}개 사건에서 자동 출제됩니다.`}
      </p>
    </div>
  );
}

/* ───────── 문제 화면 ───────── */
function Question({ s, setS, onRecord, onQuit, active }) {
  const q = s.qs[s.i];
  const isOrder = q.type === "order";
  const [pick, setPick] = useState(null); // mc: 고른 보기
  const [order, setOrder] = useState([]); // order: 고른 순서
  const answered = s.results.length > s.i;
  const res = answered ? s.results[s.i] : null;
  const correctOrder = isOrder ? orderAnswer(q) : null;

  const sent = useRef(false); // 빠른 연타로 두 번 채점되는 것 방지
  const submit = useCallback(
    (ok, mine, ans) => {
      if (sent.current) return;
      sent.current = true;
      onRecord(q, ok, s.fromWrong);
      setS((p) => ({ ...p, results: [...p.results, { q, ok, mine, ans }] }));
    },
    [q, s.fromWrong, onRecord, setS]
  );

  const answerMC = useCallback(
    (k) => {
      if (answered || k >= q.choices.length) return;
      setPick(k);
      submit(k === q.answer, q.choices[k], q.choices[q.answer]);
    },
    [answered, q, submit]
  );

  const pickOrder = useCallback(
    (k) => {
      if (answered || k >= q.items.length) return;
      setOrder((o) => (o.includes(k) ? o : [...o, k]));
    },
    [answered, q]
  );

  const submitOrder = useCallback(() => {
    if (answered || order.length !== q.items.length) return;
    const ok = correctOrder.every((v, i) => v === order[i]);
    submit(
      ok,
      order.map((k) => q.items[k].t).join(" → "),
      correctOrder.map((k) => q.items[k].t).join(" → ")
    );
  }, [answered, order, q, correctOrder, submit]);

  const next = useCallback(() => {
    if (!answered) return;
    setS((p) => ({ ...p, i: p.i + 1 }));
  }, [answered, setS]);

  useEffect(() => {
    if (!active) return;
    const h = (e) => {
      if (e.target.matches?.("input, select, textarea")) return;
      if (/^[1-5]$/.test(e.key)) (isOrder ? pickOrder : answerMC)(+e.key - 1);
      else if (e.key === "Enter") {
        e.preventDefault();
        if (answered) next();
        else if (isOrder) submitOrder();
      }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [active, isOrder, answered, answerMC, pickOrder, submitOrder, next]);

  /* 보기 렌더링 */
  let choices;
  if (!isOrder) {
    choices = q.choices.map((c, k) => {
      let cls = "choice";
      if (answered && k === q.answer) cls += " correct";
      else if (answered && k === pick) cls += " wrong";
      return (
        <button key={k} className={cls} disabled={answered} onClick={() => answerMC(k)}>
          <span className="no">{k + 1}</span>
          <span>{c}</span>
        </button>
      );
    });
  } else {
    const idxs = answered ? correctOrder : q.items.map((_, k) => k);
    choices = idxs.map((k) => {
      const it = q.items[k];
      const pos = correctOrder.indexOf(k);
      const right = order[pos] === k;
      const cls = "choice" + (answered ? (right ? " correct" : " wrong") : order.includes(k) ? " picked" : "");
      return (
        <button key={k} className={cls} disabled={answered} onClick={() => pickOrder(k)}>
          <span className="no">{answered ? pos + 1 : order.includes(k) ? order.indexOf(k) + 1 : ""}</span>
          <span>
            {it.t}
            {answered && (
              <span className="sub">
                {fmtDate(it.y)}
                {!right && ` (내가 고른 순서: ${order.indexOf(k) + 1}번째)`}
              </span>
            )}
          </span>
        </button>
      );
    });
  }

  const explain = isOrder
    ? "정답 순서: " + correctOrder.map((k) => `${q.items[k].t}(${fmtShort(q.items[k].y)})`).join(" → ")
    : q.explain;
  const last = s.i + 1 >= s.qs.length;

  return (
    <div className="card run">
      <div className="qhead">
        <span className="prog">
          {s.i + 1} / {s.qs.length}
        </span>
        <span className="tag">
          {q.tag} · {unitCode(q.u)}{s.fromWrong && " · 오답 복습"}
        </span>
        <button className="ghost small" onClick={onQuit}>
          그만하기
        </button>
      </div>
      <div className="bar">
        <div style={{ width: (s.results.length / s.qs.length) * 100 + "%" }} />
      </div>
      <h3 className="qtext">{q.text}</h3>
      {q.src && <pre className="src">{q.src}</pre>}
      <div className="choices">{choices}</div>

      {res && (
        <div className={"feedback " + (res.ok ? "ok" : "bad")}>
          <strong>{res.ok ? "정답!" : "오답 — 정답: " + res.ans}</strong>
          {explain}
        </div>
      )}

      <div className="qfoot">
        {isOrder && !answered && (
          <>
            <button className="ghost" onClick={() => setOrder([])}>
              다시 고르기
            </button>
            <button className="primary" disabled={order.length !== q.items.length} onClick={submitOrder}>
              제출
            </button>
          </>
        )}
        {answered && (
          <button className="primary" onClick={next} autoFocus>
            {last ? "결과 보기" : "다음 →"}
          </button>
        )}
      </div>
      <p className="hint kbd">키보드: 1~5 보기 선택 · Enter 다음</p>
    </div>
  );
}

/* ───────── 결과 화면 ───────── */
function Result({ s, onBack, onRetry }) {
  const n = s.results.length;
  const c = s.results.filter((r) => r.ok).length;
  const pct = n ? Math.round((c / n) * 100) : 0;
  const wrongs = s.results.filter((r) => !r.ok).map((r) => r.q);
  const msg =
    pct >= 90 ? "훌륭해요! 이 범위는 거의 완벽합니다."
    : pct >= 70 ? "좋아요. 틀린 문제만 다시 확인해 봐요."
    : pct >= 50 ? "절반은 넘었어요. 단원 정리를 한 번 더 읽고 다시 도전!"
    : "연대기와 단원 정리부터 차근차근 복습해 봐요.";
  const title = (q) => (q.tag === "어느 정부 때?" ? q.src.split("\n")[0] + " — 시기는?" : q.text);

  return (
    <div className="card result">
      <h2>결과</h2>
      <div className="score">
        <span>{pct}점</span>
        <small>
          {n}문항 중 {c}개 정답
        </small>
      </div>
      <p>{msg}</p>
      <div className="review">
        {s.results.map((r, i) => (
          <div key={i} className={"rv" + (r.ok ? "" : " bad")}>
            {r.ok ? "⭕" : "❌"} {i + 1}. {title(r.q)}
            {!r.ok && <div className="ans">정답: {r.ans}</div>}
          </div>
        ))}
      </div>
      <div className="row">
        <button className="ghost" onClick={onBack}>
          설정으로
        </button>
        {wrongs.length > 0 && (
          <button className="primary" onClick={() => onRetry(shuffle(wrongs).map(reshuffle))}>
            틀린 문제 다시 풀기
          </button>
        )}
      </div>
    </div>
  );
}

/* ───────── 퀴즈 컨테이너 ───────── */
export default function Quiz({ launch, onRecord, stat, active }) {
  const [units, setUnits] = useState(ALL);
  const [type, setType] = useState("mix");
  const [count, setCount] = useState(10);
  const [s, setS] = useState(null); // { qs, i, results, fromWrong, id }

  const start = useCallback((qs, fromWrong = false) => {
    if (!qs.length) return alert("선택한 범위에 출제할 문제가 없습니다. 범위나 유형을 바꿔 보세요.");
    setS({ qs, i: 0, results: [], fromWrong, id: Date.now() });
  }, []);

  // 다른 탭(단원 정리·오답 노트)에서 들어온 시작 요청
  useEffect(() => {
    if (!launch) return;
    if (launch.qs) start(launch.qs, !!launch.fromWrong);
    else {
      setUnits(launch.units);
      start(buildQuiz(launch.units, type, count));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launch?.id]);

  if (!s)
    return (
      <Setup
        {...{ units, setUnits, type, setType, count, setCount, stat }}
        onStart={() => start(buildQuiz(units, type, count))}
      />
    );

  const done = s.i >= s.qs.length;
  if (done) return <Result s={s} onBack={() => setS(null)} onRetry={(qs) => start(qs, true)} />;

  return (
    <Question
      key={`${s.id}-${s.i}`}
      s={s}
      setS={setS}
      onRecord={onRecord}
      active={active}
      onQuit={() => (s.results.length ? setS((p) => ({ ...p, i: p.qs.length, qs: p.qs.slice(0, p.results.length) })) : setS(null))}
    />
  );
}
