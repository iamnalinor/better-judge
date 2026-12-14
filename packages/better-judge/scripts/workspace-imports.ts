import path from "node:path";
import ts from "typescript";

const WORKSPACE_SCOPE = "@better-judge/";

const isModuleSpecifier = (node: ts.StringLiteralLike): boolean => {
  const parent = node.parent;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) {
    return parent.moduleSpecifier === node;
  }
  if (ts.isLiteralTypeNode(parent)) {
    return ts.isImportTypeNode(parent.parent);
  }
  return (
    ts.isExternalModuleReference(parent) ||
    (ts.isCallExpression(parent) &&
      parent.expression.kind === ts.SyntaxKind.ImportKeyword &&
      parent.arguments[0] === node)
  );
};

export const rewriteWorkspaceImports = (
  source: string,
  file: string,
  targets: ReadonlyMap<string, string>,
): string => {
  if (!source.includes(WORKSPACE_SCOPE)) {
    return source;
  }
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const edits: { start: number; end: number; specifier: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) &&
      node.text.startsWith(WORKSPACE_SCOPE) &&
      isModuleSpecifier(node)
    ) {
      const target = targets.get(node.text);
      if (target === undefined) {
        throw new Error(`Cannot publish ${file}: ${node.text} has no bundled export.`);
      }
      const specifier = path.relative(path.dirname(file), target).split(path.sep).join("/");
      edits.push({
        start: node.getStart(ast),
        end: node.getEnd(),
        specifier: JSON.stringify(specifier.startsWith("../") ? specifier : `./${specifier}`),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return edits.reduceRight(
    (result, { start, end, specifier }) => result.slice(0, start) + specifier + result.slice(end),
    source,
  );
};
