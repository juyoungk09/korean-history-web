import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStored } from "../lib.js";
import { UNITS } from "../data.js";

/* 모의고사 탭: Final 모의고사 · 최다빈출 공략 PDF에서 뽑은 문제를 시간 제한 시험으로 푼다.
   문제 자료(public/exams/)는 저작권 보호 자료라 .gitignore에 들어 있고 로컬에서만 존재한다.
   만들기: python scripts/extract-exams.py */

const BASE = import.meta.env.BASE_URL + "exams/";
const CIRC = "①②③④⑤";
const LIMITS = [0, 10, 15, 20, 25, 30, 40, 50];
// 문항당 1.5분 기준, 5분 단위로 올림 (11문항 → 20분, 16문항 → 25분, 20문항 → 30분)
const defaultLimit = (e) => Math.ceil((e.questions.length * 1.5) / 5) * 5;

const mmss = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const minText = (ms) => {
  const m = Math.round(ms / 60000);
  return m < 1 ? "1분 미만" : `${m}분`;
};
const dateText = (t) => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const unitLabel = (id) => {
  const u = UNITS.find((x) => x.id === id);
  return u ? `${u.code} ${u.name}` : "";
};

/** 객관식 채점: 고른 보기 집합이 정답 집합과 같아야 정답 */
function gradeMC(q, mine) {
  if (!Array.isArray(mine) || !mine.length) return false;
  const a = [...q.answer].sort().join(",");
  return [...mine].sort().join(",") === a;
}
const answerText = (q) => (q.type === "mc" ? q.answer.map((k) => CIRC[k]).join(", ") : q.answer);
const mineText = (q, mine) => {
  if (q.type === "mc") return Array.isArray(mine) && mine.length ? mine.map((k) => CIRC[k]).join(", ") : "안 풂";
  return mine && String(mine).trim() ? String(mine) : "안 씀";
};

/** 해설을 읽기 좋게: ①~⑤, ㄱ~ㄹ 앞에서 줄을 나눈다 */
function Explain({ text }) {
  const parts = text
    .replace(/\s*\n\s*/g, " ")
    .split(/\s(?=[①②③④⑤](?!\s*[,·~]))|\s(?=[ㄱㄴㄷㄹㅁ]\.\s?)/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= 1) return <p className="ex-p">{text}</p>;
  return (
    <ul className="ex-list">
      {parts.map((p, i) => {
        const m = p.match(/^([①②③④⑤]|[ㄱㄴㄷㄹㅁ]\.)\s?(.*)$/s);
        return m ? (
          <li key={i}>
            <b className="ex-mark">{m[1]}</b>
            <span>{m[2]}</span>
          </li>
        ) : (
          <li key={i} className="ex-lead">
            {p}
          </li>
        );
      })}
    </ul>
  );
}

/** 원본 문항 이미지 (+ 텍스트 보기) */
function QuestionBody({ q, textMode }) {
  if (textMode) {
    return (
      <div className="xq-text">
        {q.passage && <pre className="src">{q.passage}</pre>}
        <h3 className="qtext">
          {q.n}. {q.stem}
        </h3>
        {q.src && <pre className="src">{q.src}</pre>}
        {q.figs.map((f) => (
          <img key={f} className="xq-fig" src={BASE + "img/" + f} alt="문항 그림" loading="lazy" />
        ))}
      </div>
    );
  }
  return (
    <div className="xq-img">
      {q.img.map((f) => (
        <img key={f} src={BASE + "img/" + f} alt={`${q.n}번 문제: ${q.stem}\n${q.src}`} loading="lazy" />
      ))}
    </div>
  );
}

/* ───────── 시험 목록 ───────── */
function ExamList({ data, hist, onStart, onBook, resume, onResume }) {
  const finals = data.exams.filter((e) => e.kind === "final");
  const tops = data.exams.filter((e) => e.kind === "top");
  const [limits, setLimits] = useState({});
  const limitOf = (e) => limits[e.id] ?? defaultLimit(e);

  const card = (e) => {
    const H = hist[e.id] || [];
    const best = H.length ? Math.max(...H.map((h) => h.score / h.total)) : null;
    const last = H[H.length - 1];
    const nShort = e.questions.filter((q) => q.type === "short").length;
    return (
      <div className="xcard" key={e.id}>
        <div className="xcard-head">
          <h3>{e.title}</h3>
          <span className="muted">
            {e.questions.length}문항{nShort ? ` (서답형 ${nShort})` : ""}
            {e.unit ? ` · ${unitLabel(e.unit).split(" ")[0]}` : ""}
          </span>
        </div>
        {e.excluded?.length > 0 && (
          <p className="xcard-note">
            교과서 범위 밖 {e.excluded.length}문항(
            {e.excluded.length > 1 && e.excluded[e.excluded.length - 1] - e.excluded[0] === e.excluded.length - 1
              ? `${e.excluded[0]}~${e.excluded[e.excluded.length - 1]}`
              : e.excluded.join(", ")}
            번)은 뺐습니다.
          </p>
        )}
        <div className="xcard-stat">
          {last ? (
            <>
              최근 <b>{Math.round((last.score / last.total) * 100)}점</b>
              <span className="muted">
                {" "}
                · 최고 {Math.round(best * 100)}점 · {H.length}회 응시
              </span>
            </>
          ) : (
            <span className="muted">아직 안 풀었음</span>
          )}
        </div>
        <div className="xcard-act">
          <label className="sr" htmlFor={"lim-" + e.id}>
            제한 시간
          </label>
          <select id={"lim-" + e.id} value={limitOf(e)} onChange={(ev) => setLimits({ ...limits, [e.id]: +ev.target.value })}>
            {LIMITS.map((m) => (
              <option key={m} value={m}>
                {m ? `${m}분` : "시간 제한 없음"}
              </option>
            ))}
          </select>
          <button className="primary" onClick={() => onStart(e, limitOf(e))}>
            시험 시작
          </button>
          <button className="ghost" onClick={() => onBook(e)}>
            정답·해설
          </button>
        </div>
      </div>
    );
  };

  return (
    <section className="xlist">
      {resume && (
        <div className="xresume">
          <span>
            <b>{resume.title}</b> 시험을 풀던 중입니다
            {resume.deadline ? ` · 남은 시간 ${mmss(resume.deadline - Date.now())}` : ""}
          </span>
          <button className="primary" onClick={onResume}>
            이어서 풀기
          </button>
        </div>
      )}
      <h2 className="xh">Final 모의고사</h2>
      <p className="hint">2026년 2학기 기말 대비 · 1-1 제국주의 질서와 일제의 식민 통치 ~ 3-1 6월 민주 항쟁 이후 민주화. 실제 시험처럼 50분.</p>
      <div className="xgrid">{finals.map(card)}</div>
      <h2 className="xh">최다빈출 공략</h2>
      <p className="hint">단원별 20문제. 기본 30분.</p>
      <div className="xgrid">{tops.map(card)}</div>
      <Overview data={data} hist={hist} />
    </section>
  );
}

/** 응시 기록 요약 표 + 자주 틀린 문제 */
function Overview({ data, hist }) {
  const rows = data.exams
    .map((e) => ({ e, H: hist[e.id] || [] }))
    .filter((r) => r.H.length);
  const missCount = {};
  rows.forEach(({ e, H }) =>
    H.forEach((h) => h.wrong.forEach((n) => (missCount[e.id + ":" + n] = (missCount[e.id + ":" + n] || 0) + 1)))
  );
  const often = Object.entries(missCount)
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  if (!rows.length) return null;
  return (
    <div className="card xover">
      <h2 className="xh" style={{ marginTop: 0 }}>
        응시 기록
      </h2>
      <div className="xtbl">
        <table>
          <thead>
            <tr>
              <th>시험</th>
              <th>응시</th>
              <th>최근</th>
              <th>최고</th>
              <th>평균 걸린 시간</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ e, H }) => {
              const pct = (h) => Math.round((h.score / h.total) * 100);
              return (
                <tr key={e.id}>
                  <td>{e.title}</td>
                  <td className="num">{H.length}회</td>
                  <td className="num">{pct(H[H.length - 1])}점</td>
                  <td className="num">{Math.max(...H.map(pct))}점</td>
                  <td className="num">{minText(H.reduce((a, h) => a + h.used, 0) / H.length)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {often.length > 0 && (
        <>
          <h3 className="xh3">두 번 이상 틀린 문제</h3>
          <ul className="xoften">
            {often.map(([k, c]) => {
              const [id, n] = k.split(":");
              const e = data.exams.find((x) => x.id === id);
              const q = e?.questions.find((x) => x.n === +n);
              return (
                <li key={k}>
                  <span className="tag">
                    {e?.title} {n}번
                  </span>{" "}
                  {q?.stem} <b className="bad-text">{c}회</b>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/* ───────── 시험 화면 ───────── */
function Runner({ exam, run, setRun, onSubmit, onQuit, active }) {
  const [now, setNow] = useState(Date.now());
  const [textMode, setTextMode] = useStored("kh_exam_text", false);
  const [confirm, setConfirm] = useState(false);
  const qs = run.only ? exam.questions.filter((q) => run.only.includes(q.n)) : exam.questions;
  const q = qs[run.i];
  const mine = run.answers[q.n];
  const left = run.deadline ? run.deadline - now : null;
  const answeredN = qs.filter((x) => {
    const a = run.answers[x.n];
    return Array.isArray(a) ? a.length : a && String(a).trim();
  }).length;

  useEffect(() => {
    if (!run.deadline) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [run.deadline]);
  const submitted = useRef(false);
  useEffect(() => {
    if (left != null && left <= 0 && !submitted.current) {
      submitted.current = true;
      onSubmit(true);
    }
  }, [left, onSubmit]);

  const go = useCallback((i) => setRun((r) => ({ ...r, i: Math.max(0, Math.min(qs.length - 1, i)) })), [qs.length, setRun]);
  const pick = useCallback(
    (k) =>
      setRun((r) => {
        const cur = Array.isArray(r.answers[q.n]) ? r.answers[q.n] : [];
        const multi = q.multi;
        const next = multi ? (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k].sort()) : cur[0] === k ? [] : [k];
        return { ...r, answers: { ...r.answers, [q.n]: next } };
      }),
    [q, setRun]
  );
  const flag = () => setRun((r) => ({ ...r, flags: { ...r.flags, [q.n]: !r.flags[q.n] } }));

  useEffect(() => {
    if (!active) return;
    const h = (e) => {
      if (e.target.matches?.("input, select, textarea")) return;
      if (q.type === "mc" && /^[1-5]$/.test(e.key)) pick(+e.key - 1);
      else if (e.key === "ArrowRight") go(run.i + 1);
      else if (e.key === "ArrowLeft") go(run.i - 1);
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [active, q, pick, go, run.i]);

  const low = left != null && left < 5 * 60000;
  return (
    <div className="xrun">
      <div className="xbar">
        <div className="xbar-title">
          <b>{exam.title}</b>
          <span className="muted">
            {run.only ? "틀린 문제 다시 풀기 · " : ""}
            {answeredN}/{qs.length} 답함
          </span>
        </div>
        <div className={"xtimer" + (low ? " low" : "")} role="timer" aria-live={low ? "polite" : "off"}>
          {left != null ? mmss(left) : "시간 제한 없음"}
        </div>
        <button className="primary" onClick={() => setConfirm(true)}>
          제출
        </button>
      </div>
      {left != null && (
        <div className="bar xtime-bar">
          <div style={{ width: (Math.max(0, left) / (run.limit * 60000)) * 100 + "%" }} className={low ? "low" : ""} />
        </div>
      )}

      {confirm && (
        <div className="xconfirm" role="alertdialog" aria-label="제출 확인">
          <p>
            {qs.length - answeredN > 0 ? (
              <>
                아직 <b>{qs.length - answeredN}문제</b>를 풀지 않았습니다.{" "}
              </>
            ) : null}
            제출하면 바로 채점하고 정답과 해설을 보여 줍니다.
          </p>
          <div className="row">
            <button className="ghost" onClick={() => setConfirm(false)}>
              계속 풀기
            </button>
            <button className="primary" onClick={() => onSubmit(false)} autoFocus>
              제출하고 채점
            </button>
          </div>
        </div>
      )}

      <div className="xlayout">
        <div className="card xq">
          <div className="qhead">
            <span className="prog">
              {q.n}번 <span className="muted">({run.i + 1}/{qs.length})</span>
            </span>
            {q.multi && <span className="tag">답 여러 개</span>}
            {q.type === "short" && <span className="tag">서답형</span>}
            <button className={"ghost small" + (run.flags[q.n] ? " on" : "")} onClick={flag} aria-pressed={!!run.flags[q.n]}>
              {run.flags[q.n] ? "★ 다시 볼 문제" : "☆ 다시 볼 문제"}
            </button>
            <button className="ghost small" onClick={() => setTextMode(!textMode)}>
              {textMode ? "원본 보기" : "텍스트로 보기"}
            </button>
          </div>
          <QuestionBody q={q} textMode={textMode} />
          {q.type === "mc" ? (
            <div className={"xchoices" + (textMode ? "" : " compact")} role="group" aria-label={`${q.n}번 답 고르기`}>
              {q.choices.map((c, k) => {
                const on = Array.isArray(mine) && mine.includes(k);
                return (
                  <button key={k} className={"choice" + (on ? " picked" : "")} aria-pressed={on} onClick={() => pick(k)}>
                    <span className="no">{k + 1}</span>
                    <span>{c}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="field" style={{ marginTop: 14 }}>
              <label htmlFor={"sa-" + q.n}>답 쓰기</label>
              <textarea
                id={"sa-" + q.n}
                className="xshort"
                rows={3}
                value={mine || ""}
                onChange={(e) => setRun((r) => ({ ...r, answers: { ...r.answers, [q.n]: e.target.value } }))}
                placeholder="(1), (2)처럼 나눠서 써도 됩니다. 채점은 제출 후 정답과 비교해 직접 합니다."
              />
            </div>
          )}
          <div className="qfoot">
            <button className="ghost" disabled={run.i === 0} onClick={() => go(run.i - 1)}>
              ← 이전
            </button>
            {run.i + 1 < qs.length ? (
              <button className="primary" onClick={() => go(run.i + 1)}>
                다음 →
              </button>
            ) : (
              <button className="primary" onClick={() => setConfirm(true)}>
                제출
              </button>
            )}
          </div>
          <p className="hint kbd">키보드: 1~5 보기 고르기 · ←/→ 이전·다음</p>
        </div>

        <aside className="card xsheet" aria-label="답안지">
          <div className="xsheet-head">
            <b>답안지</b>
            <button className="ghost small" onClick={onQuit} title="시험은 저장되어 목록에서 이어서 풀 수 있습니다">
              나가기
            </button>
          </div>
          <div className="xomr">
            {qs.map((x, i) => {
              const a = run.answers[x.n];
              const done = Array.isArray(a) ? a.length : a && String(a).trim();
              return (
                <button
                  key={x.n}
                  className={(i === run.i ? "cur " : "") + (done ? "done " : "") + (run.flags[x.n] ? "flag" : "")}
                  onClick={() => go(i)}
                  aria-label={`${x.n}번${done ? " 답함" : ""}${run.flags[x.n] ? " 다시 볼 문제" : ""}`}
                >
                  <span>{x.n}</span>
                  <small>{x.type === "mc" ? (Array.isArray(a) && a.length ? a.map((k) => CIRC[k]).join("") : "") : done ? "✎" : ""}</small>
                </button>
              );
            })}
          </div>
          <p className="hint">★ 표시한 문제는 노란 테두리로 보입니다.</p>
        </aside>
      </div>
    </div>
  );
}

/* ───────── 결과 · 정답 해설 ───────── */
function Review({ exam, attempt, onBack, onRetryWrong, onSelfGrade, onRestart }) {
  const [filter, setFilter] = useState(attempt ? "wrong" : "all");
  const [textMode, setTextMode] = useState(true);
  const [open, setOpen] = useState({});
  const qs = attempt?.only ? exam.questions.filter((q) => attempt.only.includes(q.n)) : exam.questions;
  const okOf = (q) => {
    if (!attempt) return null;
    if (q.type === "mc") return gradeMC(q, attempt.answers[q.n]);
    return attempt.short?.[q.n] ?? null;
  };
  const list = qs.filter((q) => {
    if (filter === "all") return true;
    const ok = okOf(q);
    if (filter === "wrong") return ok === false || ok === null;
    if (filter === "flag") return attempt?.flags?.[q.n];
    return true;
  });
  const wrongNs = qs.filter((q) => okOf(q) === false).map((q) => q.n);
  const pending = qs.filter((q) => q.type === "short" && okOf(q) === null).length;

  return (
    <section className="xreview">
      <div className="toolbar">
        <button className="ghost" onClick={onBack}>
          ← 시험 목록
        </button>
        <h2 className="xh" style={{ margin: 0 }}>
          {exam.title} {attempt ? "결과" : "정답·해설"}
        </h2>
      </div>

      {attempt && (
        <div className="card xscore">
          <div className="score">
            <span>{Math.round((attempt.score / attempt.total) * 100)}</span>
            <small>
              점 · {attempt.score}/{attempt.total}문제 · 걸린 시간 {minText(attempt.used)}
              {attempt.timeout ? " · 시간 종료로 자동 제출" : ""}
            </small>
          </div>
          {pending > 0 && <p className="hint">서답형 {pending}문제는 아래에서 정답과 비교한 뒤 "맞음/틀림"을 눌러 주세요. 점수에 바로 반영됩니다.</p>}
          <div className="row" style={{ justifyContent: "flex-start" }}>
            <button className="primary" disabled={!wrongNs.length} onClick={() => onRetryWrong(wrongNs)}>
              틀린 {wrongNs.length}문제 다시 풀기
            </button>
            <button className="ghost" onClick={onRestart}>
              처음부터 다시
            </button>
          </div>
        </div>
      )}

      <AnswerGrid qs={qs} attempt={attempt} okOf={okOf} />

      <div className="toolbar xfilter">
        <div className="seg">
          {(attempt
            ? [
                ["wrong", "틀린 문제"],
                ["all", "전체"],
                ["flag", "★ 표시"],
              ]
            : [["all", "전체"]]
          ).map(([v, l]) => (
            <button key={v} className={filter === v ? "on" : ""} onClick={() => setFilter(v)}>
              {l}
            </button>
          ))}
        </div>
        <button className="ghost small" onClick={() => setTextMode(!textMode)}>
          문제: {textMode ? "텍스트" : "원본 이미지"}
        </button>
        <button
          className="ghost small"
          onClick={() => setOpen(Object.keys(open).length ? {} : Object.fromEntries(list.map((q) => [q.n, true])))}
        >
          {Object.keys(open).length ? "문제 모두 접기" : "문제 모두 펼치기"}
        </button>
      </div>

      {!list.length && <div className="empty">이 조건에 맞는 문제가 없습니다.</div>}
      {list.map((q) => {
        const ok = okOf(q);
        const mine = attempt?.answers[q.n];
        return (
          <article key={q.n} id={"x-" + q.n} className={"xitem" + (ok === false ? " bad" : ok ? " ok" : "")}>
            <header className="xitem-head">
              <span className="xnum">{q.n}</span>
              <div className="xitem-stem">{q.stem}</div>
              {attempt && (
                <span className={"xmark " + (ok === false ? "bad" : ok ? "ok" : "")}>{ok === null ? "채점 전" : ok ? "정답" : "오답"}</span>
              )}
            </header>
            <div className="xans">
              <div>
                <span className="muted">정답</span> <b className="ok-text">{answerText(q)}</b>
              </div>
              {attempt && (
                <div>
                  <span className="muted">내 답</span> <b className={ok === false ? "bad-text" : ""}>{mineText(q, mine)}</b>
                </div>
              )}
            </div>
            {q.type === "mc" && (
              <ol className="xopts">
                {q.choices.map((c, k) => {
                  const right = q.answer.includes(k);
                  const picked = Array.isArray(mine) && mine.includes(k);
                  return (
                    <li key={k} className={(right ? "right " : "") + (picked && !right ? "picked" : "")}>
                      <span className="no">{CIRC[k]}</span> {c}
                    </li>
                  );
                })}
              </ol>
            )}
            {attempt && q.type === "short" && (
              <div className="row" style={{ justifyContent: "flex-start" }}>
                <span className="muted">내 답이 정답과 같은 뜻인가요?</span>
                <button className={"ghost small" + (ok === true ? " on" : "")} onClick={() => onSelfGrade(q.n, true)}>
                  맞음
                </button>
                <button className={"ghost small" + (ok === false ? " on" : "")} onClick={() => onSelfGrade(q.n, false)}>
                  틀림
                </button>
              </div>
            )}
            <div className="xexplain">
              <strong>해설</strong>
              {q.explain ? <Explain text={q.explain} /> : <p className="muted">해설이 없습니다.</p>}
            </div>
            <details className="xsrc" open={!!open[q.n]} onToggle={(e) => setOpen((o) => ({ ...o, [q.n]: e.target.open || undefined }))}>
              <summary>문제 보기</summary>
              {open[q.n] && <QuestionBody q={q} textMode={textMode} />}
            </details>
          </article>
        );
      })}
    </section>
  );
}

/** 빠른 정답표: 번호별 정답 (+ 내 답, 맞고 틀림) */
function AnswerGrid({ qs, attempt, okOf }) {
  return (
    <div className="card xgridcard">
      <h3 className="xh3" style={{ marginTop: 0 }}>
        빠른 정답표
      </h3>
      <div className="xans-grid">
        {qs.map((q) => {
          const ok = okOf(q);
          return (
            <a key={q.n} href={"#x-" + q.n} className={"xans-cell" + (ok === false ? " bad" : ok ? " ok" : "")}>
              <span className="n">{q.n}</span>
              <b>{q.type === "mc" ? q.answer.map((k) => CIRC[k]).join("") : "서답"}</b>
              {attempt && q.type === "mc" && <small>{mineText(q, attempt.answers[q.n]).replace(/, /g, "")}</small>}
            </a>
          );
        })}
      </div>
    </div>
  );
}

/* ───────── 탭 본체 ───────── */
export default function Exam({ active }) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("loading");
  const [run, setRun] = useStored("kh_exam_run", null);
  const [hist, setHist] = useStored("kh_exam_hist", {});
  // 풀던 시험이 있으면 (새로고침 후에도) 바로 이어서 연다
  const [view, setView] = useState(() => (run ? { mode: "run", examId: run.examId } : { mode: "list" }));

  useEffect(() => {
    let off = false;
    fetch(BASE + "exams.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status === 404 ? "missing" : "HTTP " + r.status))))
      .then((d) => !off && (setData(d), setStatus("ok")))
      .catch((e) => !off && setStatus(e.message === "missing" || e instanceof SyntaxError ? "missing" : "error"));
    return () => {
      off = true;
    };
  }, []);

  const exam = useMemo(() => {
    const id = view.examId || (view.mode === "run" && run?.examId);
    return data?.exams.find((e) => e.id === id) || null;
  }, [data, view, run]);

  const start = (e, limit, only = null) => {
    setRun({
      examId: e.id,
      title: e.title,
      limit,
      only,
      startedAt: Date.now(),
      deadline: limit ? Date.now() + limit * 60000 : null,
      answers: {},
      flags: {},
      i: 0,
    });
    setView({ mode: "run", examId: e.id });
    window.scrollTo({ top: 0 });
  };

  const submit = useCallback(
    (timeout) => {
      if (!run) return;
      const e = data.exams.find((x) => x.id === run.examId);
      const qs = run.only ? e.questions.filter((q) => run.only.includes(q.n)) : e.questions;
      const mc = qs.filter((q) => q.type === "mc");
      const right = mc.filter((q) => gradeMC(q, run.answers[q.n]));
      const attempt = {
        at: Date.now(),
        used: Math.min(Date.now(), run.deadline || Infinity) - run.startedAt,
        timeout,
        only: run.only,
        answers: run.answers,
        flags: run.flags,
        short: {},
        score: right.length,
        total: qs.length,
        wrong: mc.filter((q) => !gradeMC(q, run.answers[q.n])).map((q) => q.n),
      };
      setHist((H) => ({ ...H, [e.id]: [...(H[e.id] || []), attempt] }));
      setRun(null);
      setView({ mode: "result", examId: e.id, at: attempt.at });
      window.scrollTo({ top: 0 });
    },
    [run, data, setHist, setRun]
  );

  const selfGrade = (n, ok) =>
    setHist((H) => {
      const list = (H[view.examId] || []).map((h) => {
        if (h.at !== view.at) return h;
        const short = { ...h.short, [n]: ok };
        const e = data.exams.find((x) => x.id === view.examId);
        const qs = h.only ? e.questions.filter((q) => h.only.includes(q.n)) : e.questions;
        const score = qs.filter((q) => (q.type === "mc" ? gradeMC(q, h.answers[q.n]) : short[q.n] === true)).length;
        const wrong = qs.filter((q) => (q.type === "mc" ? !gradeMC(q, h.answers[q.n]) : short[q.n] === false)).map((q) => q.n);
        return { ...h, short, score, wrong };
      });
      return { ...H, [view.examId]: list };
    });

  if (status === "loading") return <div className="empty">모의고사 문제를 불러오는 중…</div>;
  if (status !== "ok")
    return (
      <div className="card xmissing">
        <h2>모의고사 문제 파일이 없습니다</h2>
        <p>
          모의고사 문제는 교육지대㈜의 저작권 보호 자료라서 공개 저장소와 배포 사이트에는 올리지 않고, 이 컴퓨터에서만 씁니다.
        </p>
        <ol>
          <li>
            PDF를 프로젝트 폴더에 두고 <code>python scripts/extract-exams.py</code>를 실행합니다. (<code>pip install pymupdf</code> 필요)
          </li>
          <li>
            <code>npm run dev</code>로 연 로컬 사이트에서 이 탭을 다시 엽니다.
          </li>
        </ol>
        {status === "error" && <p className="bad-text">파일을 읽는 중 오류가 났습니다. 새로고침해 보세요.</p>}
      </div>
    );

  if (view.mode === "run" && run && exam)
    return (
      <Runner
        exam={exam}
        run={run}
        setRun={setRun}
        active={active}
        onSubmit={submit}
        onQuit={() => setView({ mode: "list" })}
      />
    );

  if ((view.mode === "result" || view.mode === "book") && exam) {
    const attempt = view.mode === "result" ? (hist[exam.id] || []).find((h) => h.at === view.at) : null;
    return (
      <Review
        key={exam.id + (view.at || "")}
        exam={exam}
        attempt={attempt}
        onBack={() => setView({ mode: "list" })}
        onRetryWrong={(ns) => start(exam, 0, ns)}
        onRestart={() => start(exam, defaultLimit(exam))}
        onSelfGrade={selfGrade}
      />
    );
  }

  return (
    <ExamList
      data={data}
      hist={hist}
      resume={run}
      onResume={() => setView({ mode: "run", examId: run.examId })}
      onStart={(e, lim) => start(e, lim)}
      onBook={(e) => {
        setView({ mode: "book", examId: e.id });
        window.scrollTo({ top: 0 });
      }}
    />
  );
}
