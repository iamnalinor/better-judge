import { use, useId, useState } from "react";
import { useNavigate } from "react-router";

import { isProviderError } from "@better-judge/contract";
import { Button, contestHref, ContestsView, Field, TextInput } from "@better-judge/ui";

import { parseContestId } from "../domain/judge-address.ts";
import { CourseContext } from "./course.ts";

/** Enter through the usual contest gate, without dropping the account's catalog filter. */
export const ContestNumber = () => {
  const id = useId();
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const number = parseContestId(value.trim());
  return (
    <form
      className="mx-auto flex w-full max-w-[440px] flex-col gap-3 px-4 pb-8"
      onSubmit={async (event) => {
        event.preventDefault();
        if (number !== undefined) {
          await navigate(contestHref.problem("", number));
        }
      }}
    >
      <Field id={id} label="Номер контеста">
        <TextInput
          id={id}
          inputMode="numeric"
          onChange={(event) => {
            setValue(event.target.value);
          }}
          value={value}
        />
      </Field>
      <Button disabled={number === undefined} type="submit" variant="primary">
        Открыть контест
      </Button>
    </form>
  );
};

export const ContestList = () => {
  const course = use(CourseContext);
  return (
    <ContestsView
      beforeCatalogRetry={async (error) => {
        if (isProviderError(error) && error.requestDiagnostic?.operation === "hse-catalog") {
          await course?.stream?.read(undefined, true);
        }
      }}
      catalogRecovery={(error) =>
        isProviderError(error) && error.requestDiagnostic?.operation === "hse-catalog" ? (
          <ContestNumber />
        ) : null
      }
    />
  );
};
