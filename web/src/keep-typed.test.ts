// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Every call of a Server Action goes through keepTyped or answerOr
// (lib/keep-typed.ts): a call that never gets an answer must not throw the
// page away with what was typed in it (P5, finding S-1).
const SRC = join(process.cwd(), "src");
const WRAPPERS = ["keepTyped", "answerOr"];

/** Calls that catch a lost answer in their own way, and why that is right. */
const OWN_WAY: Record<string, string> = {
  "app/(app)/reports/_components/SummaryEditor.tsx saveSummary":
    "saves by itself, says that it is not saved and tries again",
  "app/(app)/people/[id]/_components/ReviewEditor.tsx saveReview":
    "saves by itself, says that it is not saved and tries again",
  "app/(app)/handover/_components/HandoverBoard.tsx handOver":
    "sent in parts: _lib/parts.ts catches it and says how far it came",
  "app/(app)/sales/_components/RecordForm.tsx draft":
    "a draft by itself: says that it is not saved and tries again",
  "components/layout/CommandPalette.tsx searchRecords":
    "a search, with an error line of its own",
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

const isServerFile = (text: string) => /^\s*["']use server["']/.test(text);

/** Whether an import leads to a file of Server Actions. */
function leadsToActions(from: string, target: string): boolean {
  const base = target.startsWith("@/")
    ? join(SRC, target.slice(2))
    : target.startsWith(".")
      ? join(dirname(from), target)
      : null;
  const file = [".ts", ".tsx"].map((end) => base + end).find(existsSync);
  return base !== null && !!file && isServerFile(readFileSync(file, "utf8"));
}

/** Says what it does: a function type that gives a Promise. */
function givesPromise(
  type: ts.TypeNode | undefined,
  named: Map<string, ts.TypeNode>,
): boolean {
  if (!type) return false;
  if (ts.isFunctionTypeNode(type)) return /^Promise</.test(type.type.getText());
  if (ts.isTypeReferenceNode(type)) {
    const known = named.get(type.typeName.getText());
    return known !== undefined && known !== type && givesPromise(known, named);
  }
  return false;
}

/** The places in `text` where an action is called or used without a wrapper: "line: name". */
export function bareActions(
  text: string,
  path: string,
  isActions: (from: string, target: string) => boolean = leadsToActions,
): string[] {
  if (isServerFile(text)) return [];
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const actions = new Set<string>();
  const named = new Map<string, ts.TypeNode>();
  const each = (node: ts.Node, visit: (node: ts.Node) => void) => {
    visit(node);
    node.forEachChild((child) => each(child, visit));
  };
  each(file, (node) => {
    if (ts.isTypeAliasDeclaration(node)) named.set(node.name.text, node.type);
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !node.importClause?.isTypeOnly &&
      isActions(path, node.moduleSpecifier.text)
    ) {
      const names = node.importClause?.namedBindings;
      if (names && ts.isNamedImports(names))
        for (const one of names.elements)
          if (!one.isTypeOnly) actions.add(one.name.text);
    }
  });
  // An action handed over: a prop or a parameter called action or draft.
  each(file, (node) => {
    if (
      (ts.isParameter(node) || ts.isPropertySignature(node)) &&
      ts.isIdentifier(node.name) &&
      /^(action|draft)$/.test(node.name.text) &&
      givesPromise(node.type, named)
    )
      actions.add(node.name.text);
  });

  const wrapped = (node: ts.Node): boolean => {
    for (let up = node.parent; up; up = up.parent)
      if (
        ts.isCallExpression(up) &&
        ts.isIdentifier(up.expression) &&
        WRAPPERS.includes(up.expression.text)
      )
        return true;
    return false;
  };
  const found: string[] = [];
  const report = (node: ts.Node, what: string) =>
    found.push(
      `${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${what}`,
    );
  each(file, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      const [first] = node.arguments;
      if (name === "useActionState" && first) {
        // A function written here is looked into: its calls are found below.
        const inline = ts.isArrowFunction(first);
        const helped =
          ts.isCallExpression(first) &&
          WRAPPERS.includes(first.expression.getText());
        if (!inline && !helped) report(first, first.getText());
      }
      // Handed on as `() => save(...)`: whoever calls it has the wrapper.
      const handedOn =
        ts.isArrowFunction(node.parent) &&
        node.parent.body === node &&
        ts.isCallExpression(node.parent.parent) &&
        node.parent.parent.expression.getText() === "run";
      if (actions.has(name) && !wrapped(node) && !handedOn) report(node, name);
    }
    // <form action={save}>: nobody there to catch it.
    if (
      ts.isJsxAttribute(node) &&
      /^(action|formAction)$/.test(node.name.getText()) &&
      node.initializer &&
      ts.isJsxExpression(node.initializer) &&
      node.initializer.expression &&
      ts.isIdentifier(node.initializer.expression) &&
      actions.has(node.initializer.expression.text) &&
      /^[a-z]/.test(node.parent.parent.tagName.getText()) &&
      // The state's own `action` of useActionState has the same name as the prop.
      node.initializer.expression.text !== "action"
    )
      report(node, node.getText());
  });
  return found;
}

describe("calls of Server Actions", () => {
  it("all keep what was typed when no answer comes", () => {
    const bare = sources(SRC).flatMap((path) => {
      const name = relative(SRC, path).replaceAll("\\", "/");
      return bareActions(readFileSync(path, "utf8"), path)
        .filter((hit) => !(`${name} ${hit.split(": ")[1]}` in OWN_WAY))
        .map((hit) => `${name}:${hit}`);
    });
    expect(bare).toEqual([]);
  }, 60_000);

  it.each([
    ["useActionState(save, {});", 1],
    ["useActionState<S, FormData>(save, {});", 1],
    ["useActionState(ACTIONS[kind].run, {});", 1],
    ['useActionState(keepTyped(save, "once"), {});', 0],
    ["useActionState(async (p, d) => { await save(p, d); }, {});", 1],
    ["useActionState(async (p, d) => await keepTyped(save)(p, d), {});", 0],
    ["startTransition(async () => { const r = await save(x); });", 1],
    ["save(x).catch(() => null);", 1],
    ["void answerOr(save(x), lost).then(show);", 0],
    ["<Button onClick={() => save(x)} />;", 1],
    ["<form action={save} />;", 1],
    ["<TechForm action={save} />;", 0],
    ["function useForm(action: () => Promise<S>) { action(); }", 1],
    ["type A = (d: D) => Promise<S>; function f(action: A) { action(d); }", 1],
    ["function F({ action }: { action: () => void }) { action(); }", 0],
  ])("%s", (code, hits) => {
    const text = `import { save } from "./actions";\n${code}`;
    expect(
      bareActions(text, "x.tsx", (_, target) => target === "./actions"),
    ).toHaveLength(hits);
  });
});
