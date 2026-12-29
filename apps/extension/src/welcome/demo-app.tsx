import { useAppMessages } from "../messages.ts";
import { DemoMark } from "./demo-mark.tsx";
import { PROBLEMS } from "./demo-problems.ts";

const Statement = () => {
  const m = useAppMessages();
  return (
    <div className="wd-card">
      <div className="wd-h">
        <b>{m.statement}</b>
        <span>{m.submissions}</span>
      </div>
      <div className="wd-p">
        <h3>{m.demoTitle}</h3>
        <small>{m.demoLimits}</small>
        <p>{m.demoStatement}</p>
        <pre>
          <span>{m.input}</span>2 3
        </pre>
        <pre>
          <span>{m.output}</span>5
        </pre>
      </div>
    </div>
  );
};

const Editor = () => {
  const m = useAppMessages();
  return (
    <div className="wd-card wd-ed">
      <div className="wd-h">
        <b>GNU C</b>
        <span className="wd-btn">{m.run}</span>
        <span className="wd-btn" data-tone="ink">
          {m.submit}
        </span>
      </div>
      <pre>
        <i data-tone="thm">#include</i> <i data-tone="ex">&lt;stdio.h&gt;</i>
        {"\n\n"}
        <i data-tone="def">int</i> main(<i data-tone="def">void</i>) {"{\n    "}
        <i data-tone="def">int</i>
        {" a, b;\n    scanf("}
        <i data-tone="ex">{'"%d%d"'}</i>
        {", &a, &b);\n    printf("}
        <i data-tone="ex">{String.raw`"%d\n"`}</i>
        {", a + b);\n    "}
        <i data-tone="thm">return</i>
        {" 0;\n}"}
      </pre>
    </div>
  );
};

/** A picture of the problem page of Better Judge. */
export const DemoApp = () => {
  const m = useAppMessages();
  return (
    <>
      <div className="wd-bar">
        <span aria-hidden="true" className="wd-bar-title">
          <DemoMark size={22} />
          <b>{m.demoCourse}</b>
        </span>
      </div>
      <div aria-hidden="true" className="wd-body">
        <div className="wd-card wd-rail">
          {PROBLEMS.map(({ name, tone }) => (
            <i data-tone={tone} key={name}>
              {name}
            </i>
          ))}
        </div>
        <Statement />
        <div className="wd-col">
          <Editor />
          <div className="wd-card">
            <div className="wd-h">
              <b>{m.tests}</b>
              <span>{m.runOutput}</span>
            </div>
            <div className="wd-chips">
              <span>{m.testOne}</span>
              <span>{m.testTwo}</span>
              <span>{m.testThree}</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
