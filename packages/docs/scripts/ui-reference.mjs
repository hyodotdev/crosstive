// Reads the props of each component of `@crosstive/ui` from its TypeScript
// source: their names, types, defaults, and doc comments.

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { docsRoot } from "../lib/content-files.mjs";

const uiRoot = path.join(docsRoot, "../ui");
// The compiler the package is checked with, which has a JavaScript API.
const ts = createRequire(path.join(uiRoot, "package.json"))("typescript");

const manifest = JSON.parse(
  fs.readFileSync(path.join(uiRoot, "package.json"), "utf8"),
);
/** What an app installs only for the components that use it. */
const optional = new Set(Object.keys(manifest.peerDependenciesMeta));

/** Types in a table are cut to one line and to names a reader can look up. */
const FORMAT =
  ts.TypeFormatFlags.NoTruncation |
  ts.TypeFormatFlags.UseSingleQuotesForStringLiteralType |
  ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

/** Files whose exported types a page documents, by the name its page gives. */
function sources() {
  const components = path.join(uiRoot, "src/components");
  const files = fs
    .readdirSync(path.join(uiRoot, "examples"))
    .map((file) => path.basename(file, ".tsx"))
    .map((name) => [name, path.join(components, name, `${name}.tsx`)]);
  // Its example is a radio button inside the group.
  const radio = path.join(components, "RadioGroup/RadioButton.tsx");
  return new Map([
    ...files.map(([name, file]) => [
      name,
      name === "RadioButton" ? radio : file,
    ]),
    ["UIProvider", path.join(uiRoot, "src/providers/UIProvider.tsx")],
    ["ThemeConfig", path.join(uiRoot, "src/theme/useThemeState.ts")],
    ["Theme", path.join(uiRoot, "src/theme/types.ts")],
  ]);
}

/** The import path that holds the component, from the package's `exports`. */
function entryOf(file) {
  const { name, exports } = manifest;
  const target = `./${path.relative(uiRoot, file)}`;
  const own = Object.entries(exports).find(([, to]) => to.default === target);
  return own ? `${name}${own[0].slice(1)}` : name;
}

const colorsFile = path.join(uiRoot, "src/theme/colors.ts");

const printer = ts.createPrinter({ removeComments: true });

/** A type as its source writes it, on one line. */
const withoutComments = (node) =>
  oneLine(
    printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile()),
  );

/** Props that say nothing about what a component does. */
const COMMON = new Set(["style", "styles", "testID"]);

const oneLine = (text) => text.replace(/\s+/gu, " ").trim();

export function uiReference() {
  const { config } = ts.readConfigFile(
    path.join(uiRoot, "tsconfig.json"),
    ts.sys.readFile,
  );
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, uiRoot);
  const wanted = sources();
  const main = path.join(uiRoot, "src/index.ts");
  const program = ts.createProgram([main, ...wanted.values()], options);
  const checker = program.getTypeChecker();
  /** What a module exports, each name followed to where it is declared. */
  const exportsOf = (file) =>
    checker
      .getExportsOfModule(
        checker.getSymbolAtLocation(program.getSourceFile(file)),
      )
      .map((symbol) =>
        symbol.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(symbol)
          : symbol,
      );
  /** What an app can import from `@crosstive/ui` itself. */
  const inMain = new Set(exportsOf(main));
  const commentOf = (symbol) =>
    ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim();
  const isOurs = (declaration) =>
    declaration.getSourceFile().fileName.startsWith(`${uiRoot}/src/`);

  /** `variant = "solid"` in a parameter or a destructuring: name to default. */
  function defaultsOf(source) {
    const found = new Map();
    const visit = (node) => {
      if (
        ts.isBindingElement(node) &&
        node.initializer &&
        ts.isObjectBindingPattern(node.parent)
      ) {
        const name = (node.propertyName ?? node.name).getText();
        const value = node.initializer;
        const plain =
          ts.isStringLiteral(value) ||
          ts.isNumericLiteral(value) ||
          ts.isPrefixUnaryExpression(value) ||
          [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(
            value.kind,
          );
        if (plain && !found.has(name)) found.set(name, value.getText());
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  }

  /** Types of other packages that a type takes over whole. */
  function takesOver(declaration) {
    const parts = ts.isInterfaceDeclaration(declaration)
      ? (declaration.heritageClauses ?? []).flatMap(({ types }) => types)
      : ts.isIntersectionTypeNode(declaration.type)
        ? declaration.type.types
        : [declaration.type];
    return parts
      .filter(
        (part) =>
          !ts.isTypeLiteralNode(part) &&
          !part.getText().startsWith("PropsWithChildren<"),
      )
      .filter((part) =>
        checker
          .getTypeAtLocation(part)
          .getProperties()
          .some((one) => !one.declarations?.some(isOurs)),
      )
      .map(withoutComments);
  }

  function typeOf(property, declaration) {
    const type = checker.getTypeOfSymbolAtLocation(property, declaration);
    // An optional property is `undefined` too, which its table says already.
    const plain = type.isUnion()
      ? type.types.filter((one) => !(one.flags & ts.TypeFlags.Undefined))
      : [type];
    if (
      plain.length > 1 &&
      plain.length <= 12 &&
      plain.every(
        (one) =>
          one.isLiteral() ||
          one.flags & (ts.TypeFlags.Number | ts.TypeFlags.Null),
      )
    ) {
      return plain
        .map((one) => checker.typeToString(one, undefined, FORMAT))
        .join(" | ");
    }
    // As the author wrote it: `StyleProp<ViewStyle>`, not what it expands to.
    // A method has a return type there, not its own type.
    const source = property.declarations?.find(ts.isPropertySignature);
    // The groups of `Colors`, which have a table of their own.
    if (source?.getSourceFile().fileName === colorsFile) {
      return `Colors[${JSON.stringify(property.name)}]`;
    }
    return source?.type
      ? withoutComments(source.type)
      : checker.typeToString(
          checker.getNonNullableType(type),
          declaration,
          FORMAT,
        );
  }

  function tableOf(symbol, defaults) {
    const declaration = symbol.declarations[0];
    const type = checker.getDeclaredTypeOfSymbol(symbol);
    const properties = type
      .getProperties()
      .filter((one) => one.declarations?.some(isOurs));
    return {
      name: symbol.name,
      description: commentOf(symbol),
      extends: takesOver(declaration),
      // What every component has comes last.
      props: [
        ...properties.filter(({ name }) => !COMMON.has(name)),
        ...properties.filter(({ name }) => COMMON.has(name)),
      ].map((property) => ({
        name: property.name,
        type: typeOf(property, declaration),
        required: !(property.flags & ts.SymbolFlags.Optional),
        default: defaults.get(property.name),
        description: commentOf(property),
      })),
    };
  }

  /** Each color with its meaning, and its value in the light and the dark theme. */
  function colors() {
    const source = program.getSourceFile(colorsFile);
    const found = new Map(
      checker
        .getExportsOfModule(checker.getSymbolAtLocation(source))
        .map((symbol) => [symbol.name, symbol]),
    );
    const { outputText } = ts.transpileModule(source.text, {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    });
    const values = {};
    new Function("exports", outputText)(values);
    const rows = (type, light, dark, prefix) =>
      type.getProperties().flatMap((symbol) => {
        const name = `${prefix}${symbol.name}`;
        const [a, b] = [light[symbol.name], dark[symbol.name]];
        return typeof a === "string"
          ? [{ name, light: a, dark: b, description: commentOf(symbol) }]
          : rows(checker.getTypeOfSymbol(symbol), a, b, `${name}.`);
      });
    return rows(
      checker.getDeclaredTypeOfSymbol(found.get("Colors")),
      values.light,
      values.dark,
      "",
    );
  }

  /** The libraries an app has to install for `file`, by its imports. */
  function librariesOf(file) {
    const seen = new Set();
    const found = new Set();
    const visit = (name) => {
      if (seen.has(name)) return;
      seen.add(name);
      for (const { fileName } of ts.preProcessFile(ts.sys.readFile(name))
        .importedFiles) {
        const library = fileName.match(/^(?:@[^/]+\/)?[^/]+/u)[0];
        if (optional.has(library)) found.add(library);
        const { resolvedModule } = ts.resolveModuleName(
          fileName,
          name,
          options,
          ts.sys,
        );
        const target = resolvedModule?.resolvedFileName;
        if (target?.startsWith(`${uiRoot}/src/`)) visit(target);
      }
    };
    visit(file);
    // Reanimated 4 runs on it.
    if (found.has("react-native-reanimated"))
      found.add("react-native-worklets");
    return [...found].sort();
  }

  const reference = {};
  for (const [name, file] of wanted) {
    const source = program.getSourceFile(file);
    if (!source) throw new Error(`${file} does not exist`);
    const defaults = defaultsOf(source);
    const entry = entryOf(file);
    const tables = exportsOf(file)
      .filter((symbol) => entry !== manifest.name || inMain.has(symbol))
      // Another page has the props of another component.
      .filter(
        (symbol) =>
          symbol.name === `${name}Props` ||
          !wanted.has(symbol.name.replace(/Props$/u, "")) ||
          !symbol.name.endsWith("Props"),
      )
      .filter((symbol) =>
        symbol.declarations.some(
          (one) =>
            ts.isInterfaceDeclaration(one) || ts.isTypeAliasDeclaration(one),
        ),
      )
      .filter((symbol) => {
        const type = checker.getDeclaredTypeOfSymbol(symbol);
        return !type.isUnion() && type.getCallSignatures().length === 0;
      })
      .map((symbol) =>
        tableOf(symbol, symbol.name === `${name}Props` ? defaults : new Map()),
      )
      .filter(({ props }) => props.length > 0)
      .sort(
        (a, b) =>
          Number(b.name === `${name}Props`) - Number(a.name === `${name}Props`),
      );
    reference[name] = {
      entry,
      libraries: librariesOf(file),
      tables,
    };
  }
  return { components: reference, colors: colors() };
}
