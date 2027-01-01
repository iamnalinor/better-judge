import type { JSX, ReactNode, Ref } from "react";

import type { StandingRow } from "@better-judge/contract";

import type { useStandingsPins } from "./standings-pins.ts";

import { useMessages } from "../../i18n/messages.ts";
import { StandingsRowView, type StandingsRowViewProps } from "./standings-row.tsx";

type StandingsPinState = ReturnType<typeof useStandingsPins>;

export const HEAD_BORDER = "border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)]";

type PinnedCopiesProps = Pick<StandingsPinState, "headPin" | "pin"> & {
  readonly headCells: ReactNode;
  readonly headPinRef: Ref<HTMLDivElement>;
  readonly pinRef: Ref<HTMLDivElement>;
  readonly ownRow: StandingRow | undefined;
  readonly reveal: () => void;
  readonly rowColumns: Omit<StandingsRowViewProps, "row">;
};

/** Narrow screens fall back to fixed copies of the header and of the own row. */
export const PinnedCopies = ({
  headCells,
  headPin,
  headPinRef,
  ownRow,
  pin,
  pinRef,
  reveal,
  rowColumns,
}: PinnedCopiesProps): JSX.Element => {
  const m = useMessages();
  return (
    <>
      {headPin !== null && (
        <div
          aria-hidden="true"
          className="fixed z-20 overflow-hidden bg-paper"
          ref={headPinRef}
          style={headPin}
        >
          <div className="w-max min-w-full">
            <div
              className={`flex items-stretch ${HEAD_BORDER} bg-paper text-footnote font-semibold text-muted`}
            >
              {headCells}
            </div>
          </div>
        </div>
      )}
      {pin !== null && ownRow !== undefined && (
        <div
          className={`fixed z-20 overflow-hidden border-rule ${pin.side === "top" ? "border-b" : "border-t"}`}
          ref={pinRef}
          style={{
            left: pin.left,
            width: pin.width,
            ...(pin.side === "top"
              ? { top: pin.top }
              : {
                  bottom: 0,
                  paddingBottom: "env(safe-area-inset-bottom)",
                  background: "var(--paper)",
                }),
          }}
        >
          <div className="w-max min-w-full [&>div]:border-b-0">
            <StandingsRowView
              {...rowColumns}
              onClick={reveal}
              row={ownRow}
              title={m.showInStandings}
            />
          </div>
        </div>
      )}
    </>
  );
};
