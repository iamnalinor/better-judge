/** Template contents let us inspect participant forms without fetching linked resources. */
export function inertHtml(markup: string): DocumentFragment {
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content;
}
