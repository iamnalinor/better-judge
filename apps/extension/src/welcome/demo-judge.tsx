/** A generic picture of a classic eJudge page. The logo, names and logins are made up. */
const PROBLEMS = [
  { name: "01-1", tone: "cur" },
  { name: "01-2", tone: "ok" },
  { name: "01-3", tone: "bad" },
  { name: "01-4", tone: "" },
  { name: "01-5", tone: "" },
];

const MENU = ["Инфо", "Итог", "Посылки", "Положение участников", "Сообщения", "Настройки", "Выйти"];

const Logo = () => (
  <svg viewBox="0 0 40 40">
    <rect fill="#fdfdfd" height="40" width="40" />
    <path d="M6 6h13v13H6z" fill="#8fb57b" />
    <path d="M21 6h13v13H21z" fill="none" stroke="#5f9fe0" strokeWidth="2.4" />
    <path d="M6 21h13v13H6z" fill="none" stroke="#9a9a9a" strokeWidth="2.4" />
    <path d="M21 21h13v13H21z" fill="#4a4a4a" />
  </svg>
);

const Head = () => (
  <>
    <div className="wd-ej-head">
      <span className="wd-ej-logo">
        <Logo />
      </span>
      <div className="wd-ej-hr">
        <div className="wd-ej-title">Иванов И. И. [Основы программирования]: Сдать решение</div>
        <div className="wd-ej-menu">
          {MENU.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </div>
      </div>
    </div>
    <div className="wd-ej-status">14:25:03 / ТУРНИР ИДЁТ / приём решений</div>
    <div className="wd-ej-probs">
      {PROBLEMS.map(({ name, tone }) => (
        <span data-tone={tone} key={name}>
          {name}
        </span>
      ))}
    </div>
  </>
);

const SubmitForm = () => (
  <>
    <div className="wd-ej-sec">Отправить решение</div>
    <div className="wd-ej-form">
      <span>Язык:</span>
      <span className="wd-ej-ctl">gcc - GNU C ▾</span>
      <span>Файл:</span>
      <span>
        <span className="wd-ej-ctl">Выбрать файл</span> Файл не выбран
      </span>
      <span />
      <span className="wd-ej-ctl">Отправить!</span>
    </div>
  </>
);

export const DemoJudge = () => (
  <div aria-hidden="true" className="wd-old">
    <div className="wd-ej">
      <Head />
      <div className="wd-ej-sec">Задача 01-1 — Сумма двух чисел</div>
      <div className="wd-ej-body">
        <div className="wd-ej-box">
          Ограничение времени: 1 с<br />
          Ограничение памяти: 64M
        </div>
        <p>Даны два целых числа a и b. Выведите их сумму.</p>
        <div className="wd-ej-box wd-ej-example">
          <b>Входные данные</b>
          <b>Выходные данные</b>
          <span>2 3</span>
          <span>5</span>
        </div>
        <SubmitForm />
      </div>
    </div>
  </div>
);
