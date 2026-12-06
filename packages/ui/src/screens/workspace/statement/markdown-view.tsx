import { marked, type Token, type Tokens } from "marked";
import { Fragment, type JSX, useMemo } from "react";

import type { AttachmentLoader } from "./statement-attachments.ts";

import { renderInlineToken, renderInlineTokens } from "./markdown-inline.tsx";

export type MarkdownStatementBodyProps = {
  readonly body: string;
  readonly loadAttachment?: AttachmentLoader;
};

const isHeadingToken = (token: Token): token is Tokens.Heading =>
  token.type === "heading" && "depth" in token && typeof token.depth === "number";

const isTableToken = (token: Token): token is Tokens.Table =>
  token.type === "table" && "header" in token && Array.isArray(token.header);

const isListToken = (token: Token): token is Tokens.List =>
  token.type === "list" && "items" in token && Array.isArray(token.items);

const isBlockquoteToken = (token: Token): token is Tokens.Blockquote =>
  token.type === "blockquote" && "tokens" in token && Array.isArray(token.tokens);

const renderHeading = (
  token: Tokens.Heading,
  loadAttachment: AttachmentLoader | undefined,
  key: string,
): JSX.Element => {
  const content = renderInlineTokens(token.tokens, loadAttachment, key);
  if (token.depth <= 1) {
    return <h2 className="m-0 mt-2 text-title3 font-semibold text-ink">{content}</h2>;
  }
  if (token.depth === 2) {
    return <h3 className="m-0 mt-2 text-subhead font-semibold text-ink">{content}</h3>;
  }
  return <h4 className="m-0 mt-1 text-footnote font-semibold text-ink">{content}</h4>;
};

const renderTable = (
  token: Tokens.Table,
  loadAttachment: AttachmentLoader | undefined,
  key: string,
): JSX.Element => (
  <div className="overflow-x-auto">
    <table className="w-full border-collapse text-left text-footnote">
      <thead>
        <tr className="border-b border-rule2 bg-wash2">
          {token.header.map((cell, ci) => (
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed markdown table header
            <th className="px-3 py-2 font-semibold text-muted" key={ci}>
              {renderInlineTokens(cell.tokens, loadAttachment, `${key}-h-${ci}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {token.rows.map((row, ri) => (
          // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed markdown table row
          <tr className="border-b border-rule" key={ri}>
            {row.map((cell, ci) => (
              // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed markdown table cell
              <td className="px-3 py-2 text-ink" key={ci}>
                {renderInlineTokens(cell.tokens, loadAttachment, `${key}-r-${ri}-${ci}`)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const renderListItemChild = (
  child: Token,
  loadAttachment: AttachmentLoader | undefined,
  key: string,
): JSX.Element | null =>
  (child.type === "text" || child.type === "paragraph") &&
  "tokens" in child &&
  Array.isArray(child.tokens)
    ? renderInlineTokens(child.tokens, loadAttachment, key)
    : renderBlockToken(child, loadAttachment, key);

const renderList = (
  token: Tokens.List,
  loadAttachment: AttachmentLoader | undefined,
  key: string,
): JSX.Element => {
  const items = token.items.map((item, idx) => (
    // eslint-disable-next-line @eslint-react/no-array-index-key -- immutable AST list items
    <li className="leading-[1.6]" key={`${key}-li-${idx}`}>
      {item.task && <input checked={item.checked ?? false} disabled type="checkbox" />}
      {item.tokens.map((child, ci) => (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- immutable AST item tokens
        <Fragment key={`${key}-li-${idx}-${ci}`}>
          {renderListItemChild(child, loadAttachment, `${key}-li-${idx}-${ci}`)}
        </Fragment>
      ))}
    </li>
  ));
  return token.ordered ? (
    <ol
      className="m-0 list-decimal space-y-1 pl-5"
      start={token.start === "" ? undefined : token.start}
    >
      {items}
    </ol>
  ) : (
    <ul className="m-0 list-disc space-y-1 pl-5">{items}</ul>
  );
};

const renderContainerBlock = (
  token: Token,
  loadAttachment: AttachmentLoader | undefined,
  key: string,
): JSX.Element | null => {
  if (isHeadingToken(token)) {
    return renderHeading(token, loadAttachment, key);
  }
  if (isListToken(token)) {
    return renderList(token, loadAttachment, key);
  }
  if (isTableToken(token)) {
    return renderTable(token, loadAttachment, key);
  }
  if (isBlockquoteToken(token)) {
    return (
      <blockquote className="m-0 flex flex-col gap-2 border-l-2 border-rule2 pl-3.5 text-muted">
        {token.tokens.map((child, idx) => (
          // eslint-disable-next-line @eslint-react/no-array-index-key -- immutable AST child list
          <Fragment key={`${key}-bq-${idx}`}>
            {renderBlockToken(child, loadAttachment, `${key}-bq-${idx}`)}
          </Fragment>
        ))}
      </blockquote>
    );
  }
  return null;
};

const renderSimpleBlock = (
  token: Token,
  loadAttachment: AttachmentLoader | undefined,
  key: string,
): JSX.Element | null => {
  if (token.type === "hr") {
    return <hr className="my-2 border-0 border-t border-rule" />;
  }
  if (token.type === "html") {
    // Raw HTML is disabled: emit inert text rather than parsing HTML markup.
    return <p className="m-0 leading-[1.6] text-ink">{token.raw}</p>;
  }
  if (token.type === "code" && "text" in token && typeof token.text === "string") {
    return (
      <pre className="m-0 overflow-x-auto rounded-md bg-wash2 px-3 py-2.5 font-mono text-footnote text-ink">
        <code>{token.text}</code>
      </pre>
    );
  }
  if (token.type === "paragraph" && "tokens" in token && Array.isArray(token.tokens)) {
    return (
      <p className="m-0 leading-[1.6] text-ink">
        {renderInlineTokens(token.tokens, loadAttachment, key)}
      </p>
    );
  }
  return null;
};

const renderBlockToken = (
  token: Token,
  loadAttachment: AttachmentLoader | undefined,
  key: string,
): JSX.Element | null => {
  return token.type === "space"
    ? null
    : (renderSimpleBlock(token, loadAttachment, key) ??
        renderContainerBlock(token, loadAttachment, key) ??
        renderInlineToken(token, loadAttachment, key));
};

/** Renders Markdown statements to React elements with raw HTML completely disabled and KaTeX enabled. */
export const MarkdownStatementBody = ({
  body,
  loadAttachment,
}: MarkdownStatementBodyProps): JSX.Element => {
  const tokens = useMemo(() => marked.lexer(body), [body]);
  return (
    <div className="flex flex-col gap-3">
      {tokens.map((token, idx) => (
        // eslint-disable-next-line @eslint-react/no-array-index-key -- immutable top-level AST tokens
        <Fragment key={idx}>{renderBlockToken(token, loadAttachment, `b-${idx}`)}</Fragment>
      ))}
    </div>
  );
};
