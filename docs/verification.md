# Проверка сборок и воспроизводимость

Для проверки скачанного пакета нужны архив `.tgz`, доверенная сумма SHA-512 и полный SHA коммита выпуска. Для проверки воспроизводимости дополнительно собери пакет из этого коммита и сравни архивы побайтово.

## Проверить архив релиза

Возьми `integrity` из проверенного lock-файла приложения, а SHA коммита из нужного запуска [Publish](https://github.com/iamnalinor/better-judge/actions/workflows/publish.yml). Если вычислить ожидаемую сумму из проверяемого файла, подмену так не обнаружить.

Понадобятся Bash, OpenSSL и [GitHub CLI](https://cli.github.com/manual/gh_attestation_verify) с доступом к аттестациям. Из корня репозитория запусти команду, подставив свои значения.

```sh
archive=/path/to/better-judge.tgz
integrity='sha512-…'
release='…'  # 40 шестнадцатеричных символов
bash .github/scripts/verify-release-archive.sh "$archive" "$integrity" "$release"
```

[Скрипт](../.github/scripts/verify-release-archive.sh) сначала сравнит SHA-512, затем проверит аттестацию GitHub. Он принимает сборки из `main` репозитория `iamnalinor/better-judge`, подписанные через `.github/workflows/publish.yml`. Исходники и workflow должны соответствовать указанному коммиту. Скрипт отклоняет сборки на собственных раннерах.

При успехе увидишь `Verified Better Judge archive attestation for release` и SHA коммита. При несовпадении суммы проверь версию и файл. Если сумма совпала, но аттестация не прошла, проверь SHA, доступ через `gh auth status` и наличие аттестации у выпуска.

## Собрать пакет локально

Используй Node.js 24, npm и версию Bun из `.bun-version` выбранного коммита. На Linux для Chromium и WebKit могут понадобиться системные библиотеки. В CI их устанавливают командой `bunx --no-install playwright install --with-deps chromium webkit`.

```sh
bun install --frozen-lockfile --ignore-scripts
bunx --no-install playwright install chromium webkit
bun run build
bun run verify-pack /tmp/better-judge.tgz
```

[verify-pack](../packages/better-judge/scripts/verify-pack.ts) объединяет зависимости модулей перед упаковкой. Прямой вызов `npm pack` в каталоге пакета пропустит этот шаг. Скрипт проверяет состав архива, лицензию и точки входа. Затем устанавливает архив в два временных проекта и проверяет API в Node.js и интерфейс в Chromium и WebKit.

## Повторить сборку в двух чистых каталогах

Запусти этот блок в Bash из корня репозитория. Переменная `release` должна содержать SHA из первого шага. Для проверки своего коммита можно задать `release=$(git rev-parse HEAD)`. Изменения без коммита в сборку не попадут.

```bash
(
  set -euo pipefail
  out=$(mktemp -d)
  echo "$out"
  for name in a b; do
    mkdir "$out/$name"
    git archive "$release" | tar -x -C "$out/$name"
    (
      cd "$out/$name"
      bun install --frozen-lockfile --ignore-scripts
      bun run build
      bun run verify-pack "$out/$name.tgz"
    )
  done
  cmp "$out/a.tgz" "$out/b.tgz"
  if [[ -n ${archive:-} ]]; then
    cmp "$out/a.tgz" "$archive"
  fi
)
```

При совпадении `cmp` завершается с кодом 0 и ничего не печатает. Без переменной `archive` сравниваются только две локальные сборки. Это проверяет повторяемость на одной машине. Чтобы проверить совпадение с релизом, задай `archive` до запуска или проверь `a.tgz` по сумме и аттестации из первого шага.

Если байты различаются, сравни версии Node.js, npm и Bun, затем распакуй архивы в разные каталоги и запусти `diff -ru` между ними. Если файлы одинаковы, сравни порядок записей и метаданные через `tar -tvzf`, затем заголовки gzip. Проверка относится к npm-архиву. Docker-образы и файлы компиляторов для браузера собираются отдельно.
