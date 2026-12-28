import { DemoMark } from "./demo-mark.tsx";

const RAIL = [
  { name: "01-1", tone: "cur" },
  { name: "01-2", tone: "ok" },
  { name: "01-3", tone: "bad" },
  { name: "01-4", tone: "" },
  { name: "01-5", tone: "" },
];

const Statement = () => (
  <div className="wd-card">
    <div className="wd-h">
      <b>Описание</b>
      <span>Посылки</span>
    </div>
    <div className="wd-p">
      <h3>01-1. Сумма двух чисел</h3>
      <small>Время 1 с · Память 64 МБ</small>
      <p>Даны два целых числа a и b. Выведите их сумму.</p>
      <pre>
        <span>Ввод</span>2 3
      </pre>
      <pre>
        <span>Вывод</span>5
      </pre>
    </div>
  </div>
);

const Editor = () => (
  <div className="wd-card wd-ed">
    <div className="wd-h">
      <b>GNU C</b>
      <span className="wd-btn">▷ Запустить</span>
      <span className="wd-btn" data-tone="ink">
        Отправить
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

/** A picture of the problem page of Better Judge. Only the way back to the judge is a real button. */
export const DemoApp = ({ onBack }: { readonly onBack: () => void }) => (
  <>
    <div className="wd-bar">
      <span aria-hidden="true" className="wd-bar-title">
        <DemoMark size={22} />
        <b>Основы программирования</b>
      </span>
      <button className="wd-back" onClick={onBack} type="button">
        ‹ eJudge
      </button>
    </div>
    <div aria-hidden="true" className="wd-body">
      <div className="wd-card wd-rail">
        {RAIL.map(({ name, tone }) => (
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
            <b>Тесты</b>
            <span>Вывод запуска</span>
          </div>
          <div className="wd-chips">
            <span>Тест 1</span>
            <span>Тест 2</span>
            <span>Тест 3</span>
          </div>
        </div>
      </div>
    </div>
  </>
);
