import type { ChangeEvent, JSX } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { Clip } from "../../kit/primitives/icons.tsx";
import { UPLOAD_FILE_ACCEPT } from "./language-detect.ts";

export const EditorFileUpload = ({
  onSelectFile,
  tall = false,
}: {
  readonly onSelectFile: (file: File) => void;
  readonly tall?: boolean;
}): JSX.Element => {
  const m = useMessages();
  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file !== undefined) {
      onSelectFile(file);
    }
  };

  return (
    <label
      className={`hov relative flex flex-none cursor-pointer items-center gap-1.5 rounded-md not-disabled:hover:bg-wash ${tall ? "h-11 min-w-11 justify-center border border-rule bg-card px-2.5 text-subhead text-ink sm:px-3.5" : "h-8 px-2 text-footnote text-muted @min-[440px]:px-2.5"}`}
      title={m.loadFile}
    >
      <Clip size={tall ? 16 : 15} />
      <span className={tall ? "hidden sm:inline" : "hidden @min-[440px]:inline"}>{m.load}</span>
      <input
        accept={UPLOAD_FILE_ACCEPT}
        aria-label={m.loadFile}
        className="absolute size-px opacity-0"
        data-bj-control="upload"
        onChange={handleFileChange}
        type="file"
      />
    </label>
  );
};
