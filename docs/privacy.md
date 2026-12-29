# Better Judge: политика конфиденциальности

_Действует с 28 декабря 2026 года. [English version](#privacy-policy)_

Политика относится к браузерному расширению Better Judge. Расширение открывает контесты eJudge в удобном интерфейсе. У него нет своего сервера, аналитики и рекламы. Разработчик не получает данные пользователей.

## Что отправляется

Расширение обращается только к серверу eJudge, который ты открываешь. Туда уходят:

- логин и пароль при входе;
- код решений и выбранный язык программирования при отправке;
- вопросы жюри: задача, тема и текст. Firefox называет их личными сообщениями; почту, чаты и другую переписку расширение не читает;
- запросы за задачами, посылками, результатами и сообщениями жюри. При открытии раздела «Вопросы» расширение загружает сообщения, и сервер может отметить их прочитанными.

Когда ты нажимаешь «Открыть в Better Judge» или «Разрешить и открыть» на странице входа eJudge, расширение читает логин и пароль, которые браузер разрешает прочитать в её форме, и подставляет их в форму входа Better Judge. До этого нажатия оно их не читает. На сервер они уходят, только когда ты нажмёшь «Войти».

На `contest.solutions` расширение также читает страницы курсов ВШЭ на том же сервере, чтобы показать дедлайны. Что делает с данными сам сервер, решает его владелец.

## Что хранится в браузере

После успешного входа по кнопке «Войти» во встроенном приложении на защищённой странице расширение предлагает Chrome сохранить или обновить пароль для адреса сервера eJudge и подтверждённого логина. Решение о показе запроса принимает браузер. Расширение не запрашивает сохранённые пароли для автоматического входа. Если браузер не поддерживает эту функцию или запрещает сохранение, вход по-прежнему работает.

Менеджер паролей браузера может отдельно сохранить пароль для страницы расширения и предложить его на другом сервере. Перед входом проверь адрес сервера.

- Расширение никогда не сохраняет пароль, в том числе взятый из формы сайта.
- Чтобы восстановить вход после перезагрузки страницы и перезапуска браузера, расширение хранит в `storage.local` по адресу сервера и пути программы зашифрованную запись. В неё входят адрес и путь, ID участника, логин, отображаемое имя, `SID` и `EJSID`. Неизвлекаемый ключ AES-GCM хранится отдельно в IndexedDB расширения до очистки данных или удаления расширения. Запись заменяется при следующем входе и удаляется при выходе, отзыве доступа или отклонении истёкшей сессии сервером. На общем компьютере выходи из аккаунта после работы.
- В локальном хранилище расширения (`storage.local`) сохраняются черновики решений, неотправленный вопрос жюри, твои локальные тесты (входные данные и ожидаемые ответы), параметры локальной компиляции, последняя открытая задача, тема, язык интерфейса (`ru` или `en`) и другие настройки интерфейса. Ключи черновиков, тестов, параметров компиляции и последней задачи содержат адрес сервера, путь, номер контеста и ID участника. Эти данные остаются в профиле браузера, пока ты не очистишь данные расширения или не удалишь его — учитывай это на общем компьютере. До подтверждения отправки вместе с вопросом могут храниться номера сообщений, время попытки и описание ошибки.
- Отметка последней просмотренной посылки (с привязкой к серверу, контесту и ID участника) во фрейме хранится в памяти до перезагрузки. В отдельной вкладке приложения она хранится в `sessionStorage` до закрытия вкладки.
- Для курсов ВШЭ в `storage.local` остаются адрес публичной страницы группы, номера контестов, последние подтверждённые сроки или отметки «Без срока» и время проверки. Ключ содержит адрес сервера и ID участника. При следующей успешной проверке расширение обновляет данные. Чтобы удалить их, очисти данные расширения или удали его.
- Выбранный общий режим открытия контестов («Вручную», «Предлагать на любом eJudge» или «Открывать на любом eJudge») и список необязательных адресов, выданных вместе с ним, хранятся в `storage.local` до возврата к «Вручную» или отзыва доступа в настройках браузера.
- Список сайтов, где ты выключил кнопку «Открыть в Better Judge», хранится до её включения или отзыва доступа.
- В режимах «Вручную» и «Предлагать» автооткрытие для сайта включается после первого входа через Better Judge, а в режиме «Открывать» работает сразу на любом eJudge, в том числе на `contest.solutions`. Выбор для сайта важнее общего режима и хранится до отзыва доступа, для `contest.solutions` — до удаления расширения.
- Пока вопрос отправляется, в `storage.session` хранятся случайный идентификатор попытки и номер вкладки. Запись удаляется при освобождении блокировки или завершении сеанса браузера.
- Для каждого запроса доступа расширение сохраняет адрес контеста, номер вкладки, идентификатор запроса и, если доступен, идентификатор документа в `storage.session`. Запрос действует две минуты. Расширение удаляет запись при обработке ответа. Если окно закрылось раньше, просроченная запись удалится при следующем чтении или при завершении сеанса браузера.
- Номер и название контеста, отметка о закрытой кнопке и отметка о возврате на исходный сайт хранятся в `sessionStorage` вкладки eJudge до её закрытия.
- Открытый экран Better Judge записывается в адрес страницы после `#` и остаётся в истории браузера. Серверу эта часть адреса не отправляется.

Решения, которые ты запускаешь на своих тестах, выполняются в браузере и никуда не отправляются.

## Доступ к сайтам

Сразу после установки доступ есть только к `contest.solutions`. Можно разрешать сайты по одному через значок расширения или выбрать общий доступ на приветственной странице и в настройках. На встроенном и отдельно разрешённых сайтах браузер загружает скрипт на всех путях. При общем доступе используются шаблоны для `new-client` и `new-register`, включая варианты `.cgi` и параметры запроса. Браузер может сопоставить и текст в запросе, поэтому перед установкой обработчиков расширение проверяет сам путь. Для отзыва общего доступа выбери «Вручную».

## Передача данных

Мы не продаём данные, не передаём их третьим лицам, не используем для рекламы и оценки кредитоспособности. Данные нужны только для работы с контестами.

Вопросы и сообщения об ошибках: [GitHub Issues](https://github.com/iamnalinor/better-judge/issues). Не публикуй там пароли и личные данные.

---

# Privacy policy

_Effective December 28, 2026_

This policy covers the Better Judge browser extension, which opens eJudge programming contests in a more convenient interface. It has no server of its own, no analytics and no ads. The developer does not receive user data.

## What is sent

The extension contacts only the eJudge server that you open. It sends:

- your username and password when you sign in;
- the code of your solution and its language when you submit it;
- your questions to the jury: the problem, the subject and the text. Firefox calls them personal communications; the extension does not read email, chats or other messages;
- requests for problems, submissions, standings and messages from the jury. Opening Questions loads the messages, and the server may mark them as read.

When you press “Open in Better Judge” or “Allow and open” on an eJudge sign-in page, the extension reads the login and password that the browser makes available in its form and puts them into the sign-in form of Better Judge. It does not read them before that. They are sent to the server only when you press “Sign in”.

On `contest.solutions` the extension also reads the HSE course pages of the same server to show deadlines. The owner of the server decides how the server handles the data.

## What is stored in the browser

After you press Sign in and the server accepts your credentials in the embedded app on a secure page, the extension asks Chrome to save or update the password for the eJudge origin and the confirmed login. Chrome decides whether to show a prompt. The extension does not request saved passwords for automatic sign-in. Sign-in still works if the browser lacks this feature or blocks saving.

The browser password manager may separately save a password for the extension page and suggest it on another server. Check the server address before signing in.

- The extension never saves passwords, including those taken from the sign-in form of the site.
- To restore sign-in across reloads and browser restarts, the extension uses the server origin and entry path as a key in `storage.local`. The encrypted record contains that origin and path, participant ID, login, display name, `SID` and `EJSID`. A separate non-extractable AES-GCM key stays in extension IndexedDB until you clear extension data or uninstall. Signing in again replaces the record. Signing out, revoking access, or a server rejection of an expired session removes it. Sign out after use on shared computers.
- In the extension's local storage (`storage.local`), we keep solution drafts, an unsent question to the jury, your custom local tests (inputs and expected outputs), local compiler settings, the last opened problem, the theme, the interface language (`ru` or `en`), and other interface settings. The keys for drafts, custom tests, compiler settings and the last opened problem include the server address, path, contest number and participant ID. This data stays in your browser profile until you clear extension data or remove the extension—keep this in mind on a shared computer. Until delivery is confirmed, the question may be kept with message IDs, the time of the attempt and error details.
- A mark of the latest seen submission (keyed by server, contest and participant ID) stays in memory until the frame reloads. In a separate app tab it stays in `sessionStorage` until you close the tab.
- For HSE courses, `storage.local` also keeps the public group page URL, contest numbers, last confirmed deadlines or “no deadline” markers, and verification times. The key includes the server address and participant ID. The next successful check updates these records. Clearing extension data or removing the extension deletes them.
- Your chosen global contest-opening mode (“Manual”, “Prompt on any eJudge site”, or “Open automatically on any eJudge site”) and the optional origins granted with it are stored in `storage.local` until you switch back to “Manual” or revoke all-sites access in browser settings.
- The list of sites where you turned off the “Open in Better Judge” button is kept until you turn it on again or revoke the access.
- In Manual and Prompt modes, the first sign-in through Better Judge enables automatic opening for that site. Open automatically mode enables automatic opening immediately on every eJudge site, including `contest.solutions`. Per-site choices take priority until access is revoked or, for `contest.solutions`, until uninstall.
- While sending a question, the extension keeps a random attempt ID and the tab ID in `storage.session`. The record is removed when the lock is released or the browser session ends.
- For each access request the extension saves the contest address, tab ID, request ID and, when available, document ID in `storage.session`. A request is valid for two minutes. The extension removes the record when it handles the response. If the popup closes first, the expired record is cleared on the next read or when the browser session ends.
- The number and title of the contest, a mark that you closed the button and a mark that you returned to the original site stay in `sessionStorage` of the eJudge tab until you close it.
- The open screen of Better Judge is written to the page address after `#` and stays in the browser history. This part of the address is not sent to the server.

Solutions that you run on your own tests are executed in the browser and are not sent anywhere.

## Access to sites

Initially only `contest.solutions` is enabled. You can grant sites individually through the popup or choose broad access in the welcome page or settings. On built-in and individually granted hosts, the browser loads the script on all paths. Broad grants use patterns for `new-client` and `new-register`, including `.cgi` and query variants. Since a query can also match a pattern, the script checks the actual path before installing listeners. Choose Manual to revoke broad access.

## Sharing

We do not sell data, share it with third parties, or use it for advertising or creditworthiness. Data is used only to work with contests. The use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

Questions and bug reports: [GitHub Issues](https://github.com/iamnalinor/better-judge/issues). Do not post passwords or personal data there.
