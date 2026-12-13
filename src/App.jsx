import { useEffect, useState } from "react";
import { useStored } from "./lib.js";
import Timeline from "./components/Timeline.jsx";
import Summary from "./components/Summary.jsx";
import Quiz from "./components/Quiz.jsx";
import WrongNote from "./components/WrongNote.jsx";
import Exam from "./components/Exam.jsx";

const TABS = [
  ["timeline", "연대기"],
  ["summary", "단원 정리"],
  ["quiz", "퀴즈"],
  ["wrong", "오답 노트"],
  ["exam", "모의고사"],
];

export default function App() {
  const [tab, setTab] = useStored("kh_tab", "timeline");
  const [theme, setTheme] = useStored("kh_theme", null);
  const [wrong, setWrong] = useStored("kh_wrong_pdf", {});
  const [stat, setStat] = useStored("kh_stat_pdf", { total: 0, ok: 0 });
  const [tlUnit, setTlUnit] = useState("all");
  // 다른 탭에서 퀴즈를 시작할 때 쓰는 요청 { id, units?, qs?, fromWrong? }
  const [launch, setLaunch] = useState(null);

  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  }, [theme]);

  const go = (t) => {
    setTab(t);
    window.scrollTo({ top: 0 });
  };
  const toggleTheme = () => {
    const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    setTheme(dark ? "light" : "dark");
  };
  const startQuiz = (req) => {
    setLaunch({ ...req, id: Date.now() });
    go("quiz");
  };

  const record = (q, ok, fromWrong) => {
    setWrong((W) => {
      const next = { ...W };
      if (!ok) next[q.key] = { q, n: (W[q.key]?.n || 0) + 1, t: Date.now() };
      else if (fromWrong) delete next[q.key];
      return next;
    });
    setStat((S) => ({ total: S.total + 1, ok: S.ok + (ok ? 1 : 0) }));
  };

  const wrongCount = Object.keys(wrong).length;

  return (
    <>
      <header className="top">
        <div className="brand">
          <span className="logo">史</span>
          <div>
            <h1>한국사 II · 현대사</h1>
            <p>8·15 광복부터 오늘날까지</p>
          </div>
        </div>
        <nav className="tabs">
          {TABS.map(([k, label]) => (
            <button key={k} className={tab === k ? "active" : ""} onClick={() => go(k)}>
              {label}
              {k === "wrong" && wrongCount > 0 && <span className="badge">{wrongCount}</span>}
            </button>
          ))}
        </nav>
        <button className="icon-btn" onClick={toggleTheme} title="다크 모드 전환" aria-label="테마 전환">
          ◐
        </button>
      </header>

      <main>
        {tab === "timeline" && <Timeline unit={tlUnit} setUnit={setTlUnit} />}
        {tab === "summary" && (
          <Summary
            onQuiz={(u) => startQuiz({ units: [u] })}
            onTimeline={(u) => {
              setTlUnit(String(u));
              go("timeline");
            }}
          />
        )}
        {/* 퀴즈는 탭을 옮겨도 진행 상황이 유지되도록 숨기기만 한다 */}
        <div hidden={tab !== "quiz"}>
          <Quiz launch={launch} onRecord={record} stat={stat} active={tab === "quiz"} />
        </div>
        {/* 모의고사도 시험 중에 탭을 옮겨도 이어지도록 숨기기만 한다 */}
        <div hidden={tab !== "exam"}>
          <Exam active={tab === "exam"} />
        </div>
        {tab === "wrong" && (
          <WrongNote
            wrong={wrong}
            setWrong={setWrong}
            onQuiz={(qs) => startQuiz({ qs, fromWrong: true })}
          />
        )}
      </main>

      <footer>동아출판 한국사 II 교과서 스캔본(73~149쪽)에 실린 내용만으로 만든 학습 자료입니다. 스캔본에 없는 118~122쪽, 140~144쪽, 150쪽 이후 내용은 포함되지 않았습니다. 모의고사 탭의 문제는 이 컴퓨터에 있는 PDF에서 가져온 것으로, 공개 사이트에는 올리지 않습니다.</footer>
    </>
  );
}
