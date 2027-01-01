import { type AppMessages, useAppMessages } from "../messages.ts";
/** A generic picture of a classic eJudge page. The logo, names and logins are made up. */
import { PROBLEMS } from "./demo-problems.ts";

const menu = (m: AppMessages) => [
  m.info,
  m.summary,
  m.submissions,
  m.standings,
  m.messages,
  m.settings,
  m.signOut,
];

const Logo = () => (
  <svg viewBox="0 0 40 40">
    <rect fill="#fdfdfd" height="40" width="40" />
    <path d="M6 6h13v13H6z" fill="#8fb57b" />
    <path d="M21 6h13v13H21z" fill="none" stroke="#5f9fe0" strokeWidth="2.4" />
    <path d="M6 21h13v13H6z" fill="none" stroke="#9a9a9a" strokeWidth="2.4" />
    <path d="M21 21h13v13H21z" fill="#4a4a4a" />
  </svg>
);

const Head = () => {
  const m = useAppMessages();
  return (
    <>
      <div className="wd-ej-head">
        <span className="wd-ej-logo">
          <Logo />
        </span>
        <div className="wd-ej-hr">
          <div className="wd-ej-title">{m.demoHeading}</div>
          <div className="wd-ej-menu">
            {menu(m).map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
        </div>
      </div>
      <div className="wd-ej-status">{m.demoClock}</div>
      <div className="wd-ej-probs">
        {PROBLEMS.map(({ name, tone }) => (
          <span data-tone={tone} key={name}>
            {name}
          </span>
        ))}
      </div>
    </>
  );
};

const SubmitForm = () => {
  const m = useAppMessages();
  return (
    <>
      <div className="wd-ej-sec">{m.submitSolution}</div>
      <div className="wd-ej-form">
        <span>{m.language}</span>
        <span className="wd-ej-ctl">gcc - GNU C ▾</span>
        <span>{m.file}</span>
        <span>
          <span className="wd-ej-ctl">{m.selectFile}</span> {m.noFile}
        </span>
        <span />
        <span className="wd-ej-ctl">{m.submitNow}</span>
      </div>
    </>
  );
};

export const DemoJudge = () => {
  const m = useAppMessages();
  return (
    <div aria-hidden="true" className="wd-old">
      <div className="wd-ej">
        <Head />
        <div className="wd-ej-sec">{m.demoProblem}</div>
        <div className="wd-ej-body">
          <div className="wd-ej-box">
            {m.timeLimit}
            <br />
            {m.memoryLimit}
          </div>
          <p>{m.demoStatement}</p>
          <div className="wd-ej-box wd-ej-example">
            <b>{m.inputData}</b>
            <b>{m.outputData}</b>
            <span>2 3</span>
            <span>5</span>
          </div>
          <SubmitForm />
        </div>
      </div>
    </div>
  );
};
