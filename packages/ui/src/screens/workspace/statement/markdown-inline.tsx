import type { Token, Tokens } from "marked";

import { Fragment, type JSX, type ReactNode } from "react";

import { useMessages } from "../../../i18n/messages.ts";
import { Tex } from "../../../kit/display/tex.tsx";
import {
  type AttachmentLoader,
  type AttachmentOptions,
  extractAttachmentFile,
  isSafeExternalHref,
  useAttachmentBlobUrl,
} from "./statement-attachments.ts";
import { renderEmphasizedText } from "./statement-emphasis.tsx";

type InlineOptions = AttachmentOptions & { readonly isEmphasized?: boolean };

type AttachmentProps = ({ readonly alt: string } | { readonly children: ReactNode }) & {
  readonly file: string;
  readonly title?: string;
  readonly loadAttachment?: AttachmentLoader;
};

const Attachment = (props: AttachmentProps): JSX.Element => {
  const m = useMessages();
  const { file, loadAttachment, title } = props;
  const { failure, url } = useAttachmentBlobUrl(file, loadAttachment);
  if (failure !== null) {
    return (
      <span className="text-muted">
        <span>{"alt" in props ? props.alt : props.children}</span>{" "}
        <span className="text-bad">{m.fileFailed(file, failure)}</span>
      </span>
    );
  }
  if ("alt" in props) {
    return url === null ? (
      <span className="inline-block rounded-md bg-wash2 px-2 py-1 text-caption text-muted">
        {props.alt.length > 0 ? props.alt : file}
      </span>
    ) : (
      <img
        alt={props.alt}
        className="my-2 max-w-full rounded-md border border-rule"
        src={url}
        title={title}
      />
    );
  }
  const { children } = props;
  if (url === null) {
    return <span className="text-muted underline decoration-rule2">{children}</span>;
  }
  return (
    <a
      className="font-semibold text-def underline decoration-def/50 underline-offset-2 hover:decoration-def"
      download={file}
      href={url}
      rel="noopener noreferrer"
      title={title}
    >
      {children}
    </a>
  );
};

const renderLinkToken = (
  token: Tokens.Link,
  attachments: InlineOptions,
  key: string,
): JSX.Element => {
  const children = renderInlineTokens(token.tokens, attachments, key);
  const file = extractAttachmentFile(token.href, attachments.instance);
  if (file !== null) {
    return (
      <Attachment
        file={file}
        {...(attachments.loadAttachment !== undefined && {
          loadAttachment: attachments.loadAttachment,
        })}
        {...(token.title !== null && token.title !== undefined && { title: token.title })}
      >
        {children}
      </Attachment>
    );
  }
  if (!isSafeExternalHref(token.href)) {
    return <Fragment>{children}</Fragment>;
  }
  const shouldOpenNewTab = /^(?:https?:|mailto:)/iu.test(token.href.trim());
  return (
    <a
      className="font-semibold text-def underline decoration-def/50 underline-offset-2 hover:decoration-def"
      href={token.href}
      rel={shouldOpenNewTab ? "noopener noreferrer" : undefined}
      target={shouldOpenNewTab ? "_blank" : undefined}
      title={token.title ?? undefined}
    >
      {children}
    </a>
  );
};

const renderImageToken = (token: Tokens.Image, attachments: InlineOptions): JSX.Element => {
  const file = extractAttachmentFile(token.href, attachments.instance);
  if (file !== null) {
    return (
      <Attachment
        alt={token.text}
        file={file}
        {...(attachments.loadAttachment !== undefined && {
          loadAttachment: attachments.loadAttachment,
        })}
        {...(token.title !== null && { title: token.title })}
      />
    );
  }
  if (!isSafeExternalHref(token.href)) {
    return <Fragment>{token.text}</Fragment>;
  }
  return (
    <img
      alt={token.text}
      className="my-2 max-w-full rounded-md border border-rule"
      src={token.href}
      title={token.title ?? undefined}
    />
  );
};

const childTokensOf = (token: Token): readonly Token[] | undefined =>
  "tokens" in token && Array.isArray(token.tokens) ? token.tokens : undefined;

const renderEmphasisToken = (
  token: Token,
  attachments: InlineOptions,
  key: string,
): JSX.Element | null => {
  const children = childTokensOf(token);
  if (children === undefined) {
    return null;
  }
  if (token.type === "strong") {
    return <strong>{renderInlineTokens(children, attachments, key)}</strong>;
  }
  if (token.type === "em") {
    return <em>{renderInlineTokens(children, { ...attachments, isEmphasized: true }, key)}</em>;
  }
  return token.type === "del" ? <del>{renderInlineTokens(children, attachments, key)}</del> : null;
};

const emphasizedRenderer = ({ isEmphasized }: InlineOptions) =>
  isEmphasized === true ? renderEmphasizedText : undefined;

const renderLeafInline = (token: Token, attachments: InlineOptions): JSX.Element | null => {
  const renderText = emphasizedRenderer(attachments) ?? ((text: string) => text);
  if (token.type === "html") {
    // Raw HTML is disabled: render as inert text so tags and event handlers never become DOM nodes.
    return <Fragment>{renderText(token.raw)}</Fragment>;
  }
  if (token.type === "br") {
    return <br />;
  }
  if (token.type === "escape" && "text" in token && typeof token.text === "string") {
    return <Fragment>{renderText(token.text)}</Fragment>;
  }
  if (token.type === "codespan" && "text" in token && typeof token.text === "string") {
    return (
      <code className="rounded-sm bg-wash px-1 py-px font-mono text-[0.86em]">{token.text}</code>
    );
  }
  return null;
};

const isLinkToken = (token: Token): token is Tokens.Link =>
  token.type === "link" && "href" in token && typeof token.href === "string";

const isImageToken = (token: Token): token is Tokens.Image =>
  token.type === "image" && "href" in token && typeof token.href === "string";

export const renderInlineToken = (
  token: Token,
  attachments: InlineOptions,
  key: string,
): JSX.Element => {
  const leaf = renderLeafInline(token, attachments);
  if (leaf !== null) {
    return leaf;
  }
  if (isLinkToken(token)) {
    return renderLinkToken(token, attachments, key);
  }
  if (isImageToken(token)) {
    return renderImageToken(token, attachments);
  }
  const formatted = renderEmphasisToken(token, attachments, key);
  if (formatted !== null) {
    return formatted;
  }
  const children = childTokensOf(token);
  if (children !== undefined) {
    return <Fragment>{renderInlineTokens(children, attachments, key)}</Fragment>;
  }
  const text = "text" in token && typeof token.text === "string" ? token.text : token.raw;
  return <Tex renderText={emphasizedRenderer(attachments)}>{text}</Tex>;
};

export const renderInlineTokens = (
  tokens: readonly Token[] | undefined,
  attachments: InlineOptions,
  prefix: string,
): JSX.Element => (
  <>
    {tokens?.map((token, idx) => (
      // eslint-disable-next-line @eslint-react/no-array-index-key -- immutable AST token list
      <Fragment key={`${prefix}-${idx}`}>
        {renderInlineToken(token, attachments, `${prefix}-${idx}`)}
      </Fragment>
    ))}
  </>
);
