# Better Judge: политика конфиденциальности

_Действует с 26 декабря 2026 года. [English version](#privacy-policy)_

Политика относится к браузерному расширению Better Judge. Расширение открывает контесты eJudge в удобном интерфейсе. У него нет своего сервера, аналитики и рекламы. Разработчик не получает данные пользователей.

## Что отправляется

Расширение обращается только к серверу eJudge, который ты открываешь. Туда уходят:

- логин и пароль при входе;
- код решений и выбранный язык при отправке;
- запросы за задачами, посылками и результатами.

На `contest.solutions` расширение также читает страницы курсов ВШЭ на том же сервере, чтобы показать дедлайны. Что делает с данными сам сервер, решает его владелец. Если адрес сервера начинается с `http://`, соединение с ним не зашифровано.

## Что хранится в браузере

- Пароль и сессия eJudge живут только в памяти открытой вкладки и исчезают после её закрытия или перезагрузки.
- Черновики решений, последняя задача, тема и настройки редактора лежат в хранилище расширения. Они удаляются вместе с расширением.
- Адрес контеста, для которого запрошен доступ, хранится не дольше двух минут.
- Номер и название контеста и отметка о закрытой кнопке хранятся во вкладке eJudge до её закрытия.

Решения, которые ты запускаешь на своих тестах, выполняются в браузере и никуда не отправляются.

## Доступ к сайтам

Сразу после установки расширение работает только с `contest.solutions`. Доступ к другому серверу браузер спросит после твоего нажатия, отдельно для каждого адреса. Отозвать его можно в настройках расширений.

## Передача данных

Мы не продаём данные, не передаём их третьим лицам, не используем для рекламы и оценки кредитоспособности. Данные нужны только для работы с контестами.

Вопросы и сообщения об ошибках: [GitHub Issues](https://github.com/iamnalinor/better-judge/issues). Не публикуй там пароли и личные данные.

---

# Privacy policy

_Effective December 26, 2026_

This policy covers the Better Judge browser extension, which opens eJudge programming contests in a more convenient interface. It has no server of its own, no analytics and no ads. The developer does not receive user data.

## What is sent

The extension contacts only the eJudge server that you open. It sends:

- your login and password when you sign in;
- the code of your solution and its language when you submit it;
- requests for problems, submissions and standings.

On `contest.solutions` the extension also reads the HSE course pages of the same server to show deadlines. The owner of the server decides how the server handles the data. If its address starts with `http://`, the connection is not encrypted.

## What is stored in the browser

- The password and the eJudge session stay in the memory of the open tab and disappear when you close or reload it.
- Drafts of solutions, the last opened problem, the theme and editor settings are kept in the storage of the extension. They are removed together with it.
- The address of a contest waiting for your permission is kept for up to two minutes.
- The number and title of the contest and a mark that you closed the button stay in the eJudge tab until you close it.

Solutions that you run on your own tests are executed in the browser and are not sent anywhere.

## Access to sites

After installation the extension works only with `contest.solutions`. The browser asks for access to another server after your click, separately for each address. You can revoke it in the extension settings.

## Sharing

We do not sell data, share it with third parties, or use it for advertising or creditworthiness. Data is used only to work with contests. The use of information complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

Questions and bug reports: [GitHub Issues](https://github.com/iamnalinor/better-judge/issues). Do not post passwords or personal data there.
