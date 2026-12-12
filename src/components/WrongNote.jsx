import { answerText, reshuffle } from "../quiz.js";
import { shuffle, unitCode } from "../lib.js";

export default function WrongNote({ wrong, setWrong, onQuiz }) {
  const items = Object.entries(wrong).sort((a, b) => b[1].n - a[1].n || b[1].t - a[1].t);

  const remove = (k) =>
    setWrong((W) => {
      const next = { ...W };
      delete next[k];
      return next;
    });

  return (
    <section>
      <div className="toolbar">
        <button
          className="primary"
          disabled={!items.length}
          onClick={() => onQuiz(shuffle(items.map(([, w]) => reshuffle(w.q))).slice(0, 30))}
        >
          오답만 퀴즈로 풀기
        </button>
        <button className="ghost" onClick={() => confirm("오답 노트를 모두 지울까요?") && setWrong({})}>
          오답 노트 비우기
        </button>
        <span className="hint">오답 퀴즈에서 맞히면 노트에서 빠집니다.</span>
      </div>

      {!items.length && <div className="empty">오답 노트가 비어 있습니다. 퀴즈에서 틀린 문제가 여기에 모입니다.</div>}

      {items.map(([k, { q, n }]) => (
        <div className="wcard" key={k}>
          <div className="wq">{q.type === "order" ? "순서 배열: " + q.items.map((i) => i.t).join(" / ") : q.text}</div>
          {q.src && <pre className="src" style={{ margin: "8px 0 0" }}>{q.src}</pre>}
          <div className="wa">정답: {answerText(q)}</div>
          {q.type !== "order" && q.explain && <div className="we">{q.explain}</div>}
          <div className="wm">
            <span className="tag">{q.tag}</span>
            <span>
              {unitCode(q.u)} · {n}번 틀림
            </span>
            <button className="ghost small" onClick={() => remove(k)}>
              외웠어요 ✓
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
