import type { InstanceRef } from "@better-judge/contract";

import { judgeHost } from "../domain/judge-address.ts";

/** Browsers mark such sites in the address bar, but here it shows only the extension. */
export const InsecureNotice = ({ instance }: { readonly instance: InstanceRef }) =>
  new URL(instance.origin).protocol === "http:" && (
    <p
      className="m-0 border-b border-rule bg-(--warn-bg) px-4 py-2.5 text-center text-subhead wrap-anywhere text-ink"
      role="note"
    >
      <strong className="font-semibold">Соединение не защищено.</strong> Пароль уйдёт на{" "}
      {judgeHost(instance)} без шифрования, его могут перехватить.
    </p>
  );
