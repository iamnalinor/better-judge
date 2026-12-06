import type { JSX } from "react";

const ScreenPlaceholder = ({ title }: { readonly title: string }): JSX.Element => (
  <main className="mx-auto w-full max-w-[1088px] px-4 py-12 text-subhead text-muted sm:px-6">
    {title}
  </main>
);

export const ContestsScreenStub = (): JSX.Element => <ScreenPlaceholder title="Контесты" />;
export const LoginScreenStub = (): JSX.Element => <ScreenPlaceholder title="Вход в Better Judge" />;
export const ProblemScreenStub = (): JSX.Element => <ScreenPlaceholder title="Задача" />;
export const RunsScreenStub = (): JSX.Element => <ScreenPlaceholder title="Посылки" />;
export const RunDetailScreenStub = (): JSX.Element => <ScreenPlaceholder title="Посылка" />;
export const StandingsScreenStub = (): JSX.Element => <ScreenPlaceholder title="Результаты" />;
export const NotFoundScreenStub = (): JSX.Element => (
  <ScreenPlaceholder title="Страница не найдена" />
);
