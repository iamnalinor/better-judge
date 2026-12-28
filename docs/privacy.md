# Better Judge: политика конфиденциальности

_Действует с 28 декабря 2026 года. [English version](#privacy-policy)_

Политика относится к браузерному расширению Better Judge. Расширение открывает контесты eJudge в удобном интерфейсе. У него нет своего сервера, аналитики и рекламы. Разработчик не получает данные пользователей.

## Что отправляется

Расширение обращается только к серверу eJudge, который ты открываешь. Туда уходят:

- логин и пароль при входе;
- код решений и выбранный язык при отправке;
- запросы за задачами, посылками и результатами.

Когда ты нажимаешь «Открыть в Better Judge» или «Разрешить и открыть» на странице входа eJudge, расширение читает логин и пароль, которые браузер разрешает прочитать в её форме, и подставляет их в форму входа Better Judge. До этого нажатия оно их не читает. На сервер они уходят, только когда ты нажмёшь «Войти».

На `contest.solutions` расширение также читает страницы курсов ВШЭ на том же сервере, чтобы показать дедлайны. Что делает с данными сам сервер, решает его владелец.

## Что хранится в браузере

Менеджер паролей браузера может отдельно сохранить пароль для страницы расширения и предложить его на другом сервере. Перед входом проверь адрес сервера.

- Пароль живёт только в памяти браузера и исчезает после закрытия или перезагрузки вкладки. Расширение никогда не сохраняет пароль, в том числе взятый из формы сайта.
- Сессия входа в eJudge (пара идентификаторов `SID` и `EJSID`, привязанная к адресу сервера и пути программы) сохраняется в локальном хранилище расширения (`storage.local`, недоступном скриптам сайтов), чтобы не входить заново после обновления страницы или перезапуска браузера. Запись стирается по кнопке «Выйти», при отзыве доступа к серверу или когда сервер отклоняет истёкшую сессию. На общем компьютере выходи из аккаунта после работы.
- В локальном хранилище расширения (`storage.local`) сохраняются черновики решений, твои локальные тесты (входные данные и ожидаемые ответы), параметры локальной компиляции, последняя открытая задача, тема и настройки интерфейса. Ключи черновиков, тестов, параметров компиляции и последней задачи содержат адрес сервера, путь, номер контеста и ID участника. Эти данные остаются в профиле браузера, пока ты не очистишь данные расширения или не удалишь его — учитывай это на общем компьютере.
- Отметка последней просмотренной посылки (с привязкой к серверу, контесту и ID участника) во фрейме хранится в памяти до перезагрузки. В отдельной вкладке приложения она хранится в `sessionStorage` до закрытия вкладки.
- Для курсов ВШЭ в `storage.local` остаются адрес публичной страницы группы, номера контестов, последние подтверждённые сроки или отметки «Без срока» и время проверки. Ключ содержит адрес сервера и ID участника. При следующей успешной проверке расширение обновляет данные. Чтобы удалить их, очисти данные расширения или удали его.
- Выбранный общий режим открытия контестов («Вручную», «Предлагать на любом eJudge» или «Открывать на любом eJudge») и список необязательных адресов, выданных вместе с ним, хранятся в `storage.local` до возврата к «Вручную» или отзыва доступа в настройках браузера.
- Список сайтов, где ты выключил кнопку «Открыть в Better Judge», хранится до её включения или отзыва доступа.
- После первого входа через Better Judge расширение открывает контесты этого сайта автоматически. Это можно выключить. Расширение хранит выбор до отзыва доступа к сайту, а для `contest.solutions` до удаления расширения.
- Для каждого запроса доступа расширение сохраняет адрес контеста, номер вкладки, идентификатор запроса и, если доступен, идентификатор документа в `storage.session`. Запрос действует две минуты. Расширение удаляет запись при обработке ответа. Если окно закрылось раньше, просроченная запись удалится при следующем чтении или при завершении сеанса браузера.
- Номер и название контеста, отметка о закрытой кнопке и отметка о возврате на исходный сайт хранятся в `sessionStorage` вкладки eJudge до её закрытия.
- Открытый экран Better Judge записывается в адрес страницы после `#` и остаётся в истории браузера. Серверу эта часть адреса не отправляется.

Решения, которые ты запускаешь на своих тестах, выполняются в браузере и никуда не отправляются.

## Доступ к сайтам

Сразу после установки расширение имеет доступ только к `contest.solutions`. При первой установке открывается приветственная страница, где можно оставить режим «Вручную» (тогда доступ к новому серверу браузер спросит отдельно для каждого хоста после нажатия в окне расширения) либо разрешить расширению предлагать или открывать Better Judge на любом сервере eJudge (браузер запросит необязательный доступ ко всем сайтам, но скрипты расширения запускаются только на путях участника eJudge — `new-client` и `new-register`, на остальных страницах ничего не запускается). Поменять режим или отозвать доступ можно в настройках Better Judge.

## Передача данных

Мы не продаём данные, не передаём их третьим лицам, не используем для рекламы и оценки кредитоспособности. Данные нужны только для работы с контестами.

Вопросы и сообщения об ошибках: [GitHub Issues](https://github.com/iamnalinor/better-judge/issues). Не публикуй там пароли и личные данные.

---

# Privacy policy

_Effective December 28, 2026_

This policy covers the Better Judge browser extension, which opens eJudge programming contests in a more convenient interface. It has no server of its own, no analytics and no ads. The developer does not receive user data.

## What is sent

The extension contacts only the eJudge server that you open. It sends:

- your login and password when you sign in;
- the code of your solution and its language when you submit it;
- requests for problems, submissions and standings.

When you press “Открыть в Better Judge” (Open in Better Judge) or “Разрешить и открыть” (Allow and open) on an eJudge sign-in page, the extension reads the login and password that the browser makes available in its form and puts them into the sign-in form of Better Judge. It does not read them before that. They are sent to the server only when you press “Войти” (Sign in).

On `contest.solutions` the extension also reads the HSE course pages of the same server to show deadlines. The owner of the server decides how the server handles the data.

## What is stored in the browser

The browser password manager may separately save a password for the extension page and suggest it on another server. Check the server address before signing in.

- The password stays in the memory of the browser and disappears when you close or reload the tab. The extension never saves passwords, including those taken from the sign-in form of the site.
- Your eJudge sign-in session (the `SID` and `EJSID` pair, keyed by the server address and entry path) is stored in the extension's local storage (`storage.local`, inaccessible to page scripts) so you stay signed in across page reloads and browser restarts. It is erased when you sign out (“Выйти”), revoke access to the server, or when the server rejects an expired session. Sign out after finishing on a shared computer.
- In the extension's local storage (`storage.local`), we keep solution drafts, your custom local tests (inputs and expected outputs), local compiler settings, the last opened problem, the theme and interface settings. The keys for drafts, custom tests, compiler settings and the last opened problem include the server address, path, contest number and participant ID. This data stays in your browser profile until you clear extension data or remove the extension—keep this in mind on a shared computer.
- A mark of the latest seen submission (keyed by server, contest and participant ID) stays in memory until the frame reloads. In a separate app tab it stays in `sessionStorage` until you close the tab.
- For HSE courses, `storage.local` also keeps the public group page URL, contest numbers, last confirmed deadlines or “no deadline” markers, and verification times. The key includes the server address and participant ID. The next successful check updates these records. Clearing extension data or removing the extension deletes them.
- Your chosen global contest-opening mode (“Manual”, “Offer on any eJudge”, or “Open on any eJudge”) and the optional origins granted with it are stored in `storage.local` until you switch back to “Manual” or revoke all-sites access in browser settings.
- The list of sites where you turned off the “Открыть в Better Judge” button is kept until you turn it on again or revoke the access.
- After you first sign in through Better Judge on a site, the extension opens contests there automatically. You can turn this off. The extension keeps your choice until you revoke access to the site. For `contest.solutions`, it keeps your choice until you remove the extension.
- For each access request the extension saves the contest address, tab ID, request ID and, when available, document ID in `storage.session`. A request is valid for two minutes. The extension removes the record when it handles the response. If the popup closes first, the expired record is cleared on the next read or when the browser session ends.
- The number and title of the contest, a mark that you closed the button and a mark that you returned to the original site stay in `sessionStorage` of the eJudge tab until you close it.
- The open screen of Better Judge is written to the page address after `#` and stays in the browser history. This part of the address is not sent to the server.

Solutions that you run on your own tests are executed in the browser and are not sent anywhere.

## Access to sites

Right after installation the extension has access only to `contest.solutions`. On first install a welcome page lets you either keep manual mode (where the browser asks for access to each new host separately after your click in the popup) or allow the extension to offer or open Better Judge on any eJudge server (the browser requests the optional all-sites permission, while content scripts are registered only for eJudge participant URLs `new-client` and `new-register` and never run on ordinary websites). You can change the mode or revoke access at any time in the Better Judge settings.

## Sharing

We do not sell data, share it with third parties, or use it for advertising or creditworthiness. Data is used only to work with contests. The use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

Questions and bug reports: [GitHub Issues](https://github.com/iamnalinor/better-judge/issues). Do not post passwords or personal data there.
