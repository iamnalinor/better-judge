// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, test } from "vitest";

import { ContestNumber } from "../src/app/contest-list.tsx";

afterEach(cleanup);

test("only a valid contest number opens the usual account route", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<ContestNumber />} path="/" />
        <Route element={<p>Задачи</p>} path="/contests/42" />
      </Routes>
    </MemoryRouter>,
  );
  const field = screen.getByRole("textbox", { name: "Номер контеста" });
  await user.type(field, "0");
  expect(screen.getByRole("button")).toHaveProperty("disabled", true);
  await user.clear(field);
  await user.type(field, "42{Enter}");
  await screen.findByText("Задачи");
});
