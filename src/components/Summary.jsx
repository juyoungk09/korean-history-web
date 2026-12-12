import { QUESTIONS, SUMMARY, UNITS } from "../data.js";
import { unitCode, unitName, useStored } from "../lib.js";

export default function Summary({ onQuiz, onTimeline }) {
  const [u, setU] = useStored("kh_sum", 1);
  const s = SUMMARY.find((x) => x.u === u);
  const n = QUESTIONS.filter((q) => q.u === u).length;

  return (
    <div className="sum-layout">
      <aside className="sum-nav">
        {UNITS.map((x) => (
          <button
            key={x.id}
            className={x.id === u ? "on" : ""}
            onClick={() => {
              setU(x.id);
              window.scrollTo({ top: 0 });
            }}
          >
            <b>{x.code}</b>
            {x.name}
          </button>
        ))}
      </aside>
      <article className="sum-body">
        <h2>
          {unitCode(u)}. {unitName(u)}
        </h2>
        {/* 정리 내용은 data.js에 직접 작성한 정적 HTML */}
        {s && <div dangerouslySetInnerHTML={{ __html: s.html }} />}
        <div className="sum-quiz row">
          <button className="ghost" onClick={() => onTimeline(u)}>
            이 단원 연대기 보기
          </button>
          <button className="primary" onClick={() => onQuiz(u)}>
            이 단원 퀴즈 풀기 (문제 은행 {n}문항 + 자동 출제)
          </button>
        </div>
      </article>
    </div>
  );
}
