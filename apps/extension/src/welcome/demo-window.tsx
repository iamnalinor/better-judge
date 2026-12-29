import type { AccessMode } from "../domain/access-mode.ts";
import type { DemoState } from "./done-text.ts";

import { useAppMessages } from "../messages.ts";
import { DemoApp } from "./demo-app.tsx";
import { DemoJudge } from "./demo-judge.tsx";
import { CrossIcon, DemoMark } from "./demo-mark.tsx";

type Props = {
  readonly mode: AccessMode;
  readonly onState: (state: DemoState) => void;
  readonly state: DemoState;
};

/** The icon of the extension in the toolbar of the browser. Opens the popup in manual mode or returns to eJudge when open. */
const ToolbarIcon = ({ mode, onState, state }: Props) => {
  const m = useAppMessages();
  if (state === "open") {
    return (
      <button
        aria-label={m.backViaIcon}
        className="wd-ext"
        onClick={() => {
          onState("rest");
        }}
        title={m.backViaExtension}
        type="button"
      >
        <DemoMark size={20} />
      </button>
    );
  }
  if (mode !== "manual") {
    return (
      <span aria-hidden="true" className="wd-ext">
        <DemoMark size={20} />
      </span>
    );
  }
  return (
    <button
      aria-expanded={state === "popup"}
      aria-label={m.icon}
      className="wd-ext"
      data-focus="rest"
      data-pulse={state === "rest"}
      onClick={() => {
        onState(state === "popup" ? "rest" : "popup");
      }}
      type="button"
    >
      <DemoMark size={20} />
    </button>
  );
};

/** The popup of the extension on a judge it has no access to yet. */
const Popup = ({ onState }: Pick<Props, "onState">) => {
  const m = useAppMessages();
  return (
    <>
      <button
        aria-hidden="true"
        className="wd-backdrop"
        onClick={() => {
          onState("rest");
        }}
        tabIndex={-1}
        type="button"
      />
      <div aria-label={m.popup} className="wd-popup" role="group">
        <div className="wd-popup-top">
          <DemoMark size={20} />
          <b>better judge</b>
          <button
            aria-label={m.close}
            className="wd-popup-x"
            onClick={() => {
              onState("rest");
            }}
            type="button"
          >
            <CrossIcon />
          </button>
        </div>
        <b>{m.demoCourse}</b>
        <span>{m.allowAccess}</span>
        <button
          className="wd-popup-go"
          data-focus="popup"
          onClick={() => {
            onState("open");
          }}
          type="button"
        >
          {m.allowAndOpen}
        </button>
      </div>
    </>
  );
};

/** The button that the extension puts on a judge page. */
const Banner = ({ onState, state }: Omit<Props, "mode">) => {
  const m = useAppMessages();
  return (
    <div className="wd-banner" inert={state === "open"}>
      <button
        data-focus="rest"
        onClick={() => {
          onState("open");
        }}
        type="button"
      >
        <DemoMark size={26} />
        {m.openInJudge}
      </button>
      <span aria-hidden="true">
        <CrossIcon />
      </span>
    </div>
  );
};

export const DemoWindow = ({ mode, onState, state }: Props) => {
  const m = useAppMessages();
  return (
    <div className="wd-win">
      <div className="wd-tool">
        <span aria-hidden="true" className="wd-dots">
          <i />
          <i />
          <i />
        </span>
        <span aria-hidden="true" className="wd-addr">
          ejudge.example.org/cgi-bin/new-client
        </span>
        <ToolbarIcon mode={mode} onState={onState} state={state} />
      </div>
      <div className="wd-stage">
        {mode === "offer" && <Banner onState={onState} state={state} />}
        {state === "popup" && <Popup onState={onState} />}
        {mode === "manual" && state === "rest" && (
          <span aria-hidden="true" className="wd-callout">
            {m.clickIcon}
          </span>
        )}
        <DemoJudge />
        <div className="wd-new" inert={state !== "open"}>
          <DemoApp />
        </div>
        <i aria-hidden="true" className="wd-ring" />
      </div>
    </div>
  );
};
