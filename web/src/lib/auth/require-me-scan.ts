import ts from "typescript";

/**
 * The requireMe() check on source code, read as a syntax tree (P2-T01, in
 * place of the P1-T08 text scan). Used by require-me.test.ts only. Comments
 * and strings are not code to it, and a file with one checked function and
 * one unchecked is caught, because each function is looked at by itself.
 *
 * Known limits. It is a safety net for ordinary code; RLS decides what is
 * read. It does not see: work done while a module loads; a getter or a
 * wrapper that runs code when an imported value is only read; a loader that
 * takes a `me: Me` its caller made up; what a route handler does before it
 * reaches the module that checks; a "use server" function built at run time.
 */

type Fn =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration;

export interface ScannedExport {
  /** "default" for the default export. */
  name: string;
  /** Null when the export is not a function written in this file. */
  fn: Fn | null;
}

export function parse(path: string, text: string): ts.SourceFile {
  return ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    /x$/.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

function unwrap(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
    ? unwrap(node.expression)
    : node;
}

function asFunction(node: ts.Expression | undefined): Fn | null {
  if (!node) return null;
  const bare = unwrap(node);
  return ts.isArrowFunction(bare) || ts.isFunctionExpression(bare)
    ? bare
    : null;
}

function hasDirective(
  statements: readonly ts.Statement[],
  directive: string,
): boolean {
  for (const s of statements) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression))
      return false; // directives come first
    if (s.expression.text === directive) return true;
  }
  return false;
}

export function isServerModule(file: ts.SourceFile): boolean {
  return hasDirective(file.statements, "use server");
}

/** Every value the module exports; types are left out. */
export function exportsOf(file: ts.SourceFile): ScannedExport[] {
  const local = new Map<string, Fn | null>();
  const out: ScannedExport[] = [];
  const flags = (s: ts.Statement) =>
    ts.canHaveModifiers(s) ? (ts.getModifiers(s) ?? []).map((m) => m.kind) : [];
  for (const s of file.statements) {
    const exported = flags(s).includes(ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(s)) {
      if (s.name) local.set(s.name.text, s);
      if (exported && s.body)
        out.push({
          name: flags(s).includes(ts.SyntaxKind.DefaultKeyword)
            ? "default"
            : (s.name?.text ?? "default"),
          fn: s,
        });
    } else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        const name = d.name.getText(file);
        const fn = asFunction(d.initializer);
        local.set(name, fn);
        if (exported) out.push({ name, fn });
      }
    } else if (ts.isClassDeclaration(s) && exported) {
      out.push({ name: s.name?.text ?? "default", fn: null });
    }
  }
  for (const s of file.statements) {
    if (ts.isExportAssignment(s)) {
      const value = unwrap(s.expression);
      out.push({
        name: "default",
        fn: ts.isIdentifier(value)
          ? (local.get(value.text) ?? null)
          : asFunction(value),
      });
    } else if (ts.isExportDeclaration(s) && !s.isTypeOnly) {
      if (!s.exportClause || ts.isNamespaceExport(s.exportClause)) {
        out.push({ name: "*", fn: null });
        continue;
      }
      for (const e of s.exportClause.elements) {
        if (e.isTypeOnly) continue;
        out.push({
          name: e.name.text,
          fn: s.moduleSpecifier
            ? null
            : (local.get((e.propertyName ?? e.name).text) ?? null),
        });
      }
    }
  }
  return out;
}

/** Functions with their own "use server" inside a module that has none. */
export function inlineServerFunctions(file: ts.SourceFile): Fn[] {
  const found: Fn[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node) ||
        ts.isMethodDeclaration(node)) &&
      node.body &&
      ts.isBlock(node.body) &&
      hasDirective(node.body.statements, "use server")
    )
      found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Whether requireMe in this file is the one from lib/auth/require-me, under its own name. */
export function importsRequireMe(file: ts.SourceFile): boolean {
  return file.statements.some(
    (s) =>
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text === "@/lib/auth/require-me" &&
      !s.importClause?.isTypeOnly &&
      s.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(s.importClause.namedBindings) &&
      s.importClause.namedBindings.elements.some(
        (e) => !e.isTypeOnly && !e.propertyName && e.name.text === "requireMe",
      ),
  );
}

/** Something in it runs code: a call, `new`, an await or a tagged template. */
function doesWork(node: ts.Node): boolean {
  return (
    ts.isCallExpression(node) ||
    ts.isNewExpression(node) ||
    ts.isAwaitExpression(node) ||
    ts.isTaggedTemplateExpression(node) ||
    (ts.forEachChild(node, (child) => doesWork(child) || undefined) ?? false)
  );
}

/** Nothing runs before the body, and requireMe there is the imported one. */
function plainStart(fn: Fn): boolean {
  let shadowed = false;
  const visit = (node: ts.Node) => {
    if (
      (ts.isParameter(node) ||
        ts.isBindingElement(node) ||
        ts.isVariableDeclaration(node) ||
        ts.isFunctionDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name) &&
      node.name.text === "requireMe"
    )
      shadowed = true;
    ts.forEachChild(node, visit);
  };
  visit(fn);
  return !shadowed && !fn.parameters.some(doesWork);
}

function isAwaitCall(node: ts.Expression | undefined, name: string): boolean {
  if (!node) return false;
  const bare = unwrap(node);
  if (!ts.isAwaitExpression(bare)) return false;
  const call = unwrap(bare.expression);
  return (
    ts.isCallExpression(call) &&
    ts.isIdentifier(call.expression) &&
    call.expression.text === name &&
    !call.arguments.some(doesWork)
  );
}

/** The statement stops the function: return, throw, or a block that ends in one. */
function stops(s: ts.Statement | undefined): boolean {
  if (!s) return false;
  if (ts.isBlock(s)) return stops(s.statements.at(-1));
  return ts.isReturnStatement(s) || ts.isThrowStatement(s);
}

function awaitsAny(node: ts.Node): boolean {
  return (
    ts.isAwaitExpression(node) ||
    (ts.forEachChild(node, (child) => awaitsAny(child) || undefined) ?? false)
  );
}

/** `await name()` as a statement, a const, an assignment or a return. */
function awaits(s: ts.Statement | undefined, name: string): boolean {
  if (!s) return false;
  if (ts.isReturnStatement(s)) return isAwaitCall(s.expression, name);
  if (ts.isVariableStatement(s))
    return isAwaitCall(s.declarationList.declarations[0]?.initializer, name);
  if (!ts.isExpressionStatement(s)) return false;
  const e = s.expression;
  return isAwaitCall(
    ts.isBinaryExpression(e) &&
      e.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ? e.right
      : e,
    name,
  );
}

/** The statements that do something: no directives, no `let me;` without a value. */
function body(fn: Fn): ts.Statement[] | null {
  if (!fn.body || !ts.isBlock(fn.body)) return null;
  return fn.body.statements.filter(
    (s) =>
      !(ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression)) &&
      !(
        ts.isVariableStatement(s) &&
        s.declarationList.declarations.every((d) => !d.initializer)
      ),
  );
}

/**
 * The first thing the function does is `await requireMe()`: directly, or as
 * the first statement of a try whose catch awaits nothing and stops the
 * function (an action that answers "signed out" instead of redirecting).
 */
export function startsWithRequireMe(fn: Fn | null): boolean {
  if (!fn?.body || !plainStart(fn)) return false;
  if (!ts.isBlock(fn.body)) return isAwaitCall(fn.body, "requireMe");
  const first = body(fn)?.[0];
  if (first && ts.isTryStatement(first))
    return (
      awaits(first.tryBlock.statements[0], "requireMe") &&
      !first.finallyBlock &&
      (!first.catchClause ||
        (stops(first.catchClause.block) && !awaitsAny(first.catchClause)))
    );
  return awaits(first, "requireMe");
}

/**
 * Or it calls a helper of the same file that starts with requireMe(), and
 * stops on its answer: `const denied = await signedIn(); if (denied) return
 * denied;` or `if (!(await signedIn())) return ...;`.
 */
function startsWithHelper(fn: Fn | null, file: ts.SourceFile): boolean {
  if (!fn || !plainStart(fn)) return false;
  const helpers = file.statements.filter(
    (s): s is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(s) && startsWithRequireMe(s),
  );
  const [first, second] = body(fn) ?? [];
  if (!first) return false;
  return helpers.some((h) => {
    const name = h.name?.text ?? "";
    if (ts.isIfStatement(first)) {
      const test = unwrap(first.expression);
      return (
        ts.isPrefixUnaryExpression(test) &&
        isAwaitCall(test.operand, name) &&
        stops(first.thenStatement)
      );
    }
    if (!ts.isVariableStatement(first) || !awaits(first, name)) return false;
    const kept = first.declarationList.declarations[0].name.getText(file);
    if (!second || !ts.isIfStatement(second)) return false;
    const test = unwrap(second.expression);
    const about = ts.isPrefixUnaryExpression(test) ? test.operand : test;
    return (
      ts.isIdentifier(about) &&
      about.text === kept &&
      stops(second.thenStatement)
    );
  });
}

/** Its first parameter is the signed-in person: `me: Me`. */
export function takesMe(fn: Fn | null): boolean {
  const type = fn?.parameters[0]?.type;
  return (
    type !== undefined &&
    ts.isTypeReferenceNode(type) &&
    ts.isIdentifier(type.typeName) &&
    type.typeName.text === "Me"
  );
}

/** Some `await requireMe()` runs in this file (for a module a handler delegates to). */
export function callsRequireMe(file: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node) => {
    if (ts.isAwaitExpression(node) && isAwaitCall(node, "requireMe"))
      found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(file);
  return found && importsRequireMe(file);
}

/** Exports that run on a request, each of which must check the person itself. */
export function unchecked(file: ts.SourceFile, names?: string[]): string[] {
  const imported = importsRequireMe(file);
  return exportsOf(file)
    .filter((e) => !names || names.includes(e.name))
    .filter(
      (e) =>
        !imported ||
        !(startsWithRequireMe(e.fn) || startsWithHelper(e.fn, file)),
    )
    .map((e) => e.name);
}

/** Exported async functions of a module that reads the database, which neither check nor take the person. */
export function looseLoaders(file: ts.SourceFile): string[] {
  return exportsOf(file)
    .filter(
      ({ fn }) =>
        fn !== null &&
        (ts.getModifiers(fn) ?? []).some(
          (m) => m.kind === ts.SyntaxKind.AsyncKeyword,
        ) &&
        !startsWithRequireMe(fn) &&
        !takesMe(fn),
    )
    .map((e) => e.name);
}
