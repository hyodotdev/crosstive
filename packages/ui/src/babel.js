// The Babel plugin: turns `styled` and `css` templates into StyleSheet entries
// plus code for the interpolated values. css-core decides what a declaration
// means, for this plugin and for the runtime parser. Plain JavaScript, because
// Babel loads it from node_modules.

const { template, types: t } = require("@babel/core");
const { addNamed } = require("@babel/helper-module-imports");
const {
  Slot,
  SlotText,
  isShorthand,
  joinTemplate,
  parseTemplate,
} = require("./styled/css-core");

/** @import { NodePath } from "@babel/core" */
/** @import { DynamicEntry, Style } from "./styled/css-core" */

const STYLED = "@crosstive/ui/styled";
/** The entries of this package that export `styled` and `css`. */
const SOURCES = new Set(["@crosstive/ui", STYLED]);

const buildResolveHelper = template.statement(
  `const NAME = (value, props) =>
    typeof value === 'function' ? value(props) : value;`,
);

function toPropertyKey(/** @type {string} */ key) {
  return t.isValidIdentifier(key) ? t.identifier(key) : t.stringLiteral(key);
}

function getProgram(/** @type {NodePath} */ path) {
  return /** @type {NodePath<t.Program>} */ (
    path.scope.getProgramParent().path
  );
}

/** Insert a statement below the imports, after anything inserted before. */
function insertAtTop(
  /** @type {NodePath} */ path,
  /** @type {import("./babel").PluginState} */ state,
  /** @type {t.VariableDeclaration} */ node,
) {
  if (state.lastInserted) {
    [state.lastInserted] = state.lastInserted.insertAfter(node);
    return;
  }

  // There is always one: the statement that holds the template.
  const target = getProgram(path)
    .get("body")
    .find((statement) => !statement.isImportDeclaration());
  if (target) [state.lastInserted] = target.insertBefore(node);
}

function addImport(
  /** @type {NodePath} */ path,
  /** @type {import("./babel").PluginState} */ state,
  /** @type {string} */ name,
  /** @type {string} */ source,
) {
  const key = `${source}:${name}`;
  let identifier = state.addedImports.get(key);
  if (!identifier) {
    identifier = /** @type {t.Identifier} */ (
      addNamed(getProgram(path), name, source)
    );
    state.addedImports.set(key, identifier);
  }
  return t.cloneNode(identifier);
}

/** Which export of this package `node` refers to here, following aliases and scope. */
function resolveExport(
  /** @type {t.Node} */ node,
  /** @type {NodePath} */ path,
  /** @type {import("./babel").PluginState} */ state,
) {
  const isImported = (/** @type {string} */ name) => {
    const binding = path.scope.getBinding(name);
    // Another plugin may have rebuilt the imports without registering them.
    return !binding || binding.kind === "module";
  };

  if (t.isIdentifier(node)) {
    const exported = state.localNames.get(node.name);
    return exported && isImported(node.name) ? exported : null;
  }
  if (
    t.isMemberExpression(node) &&
    !node.computed &&
    t.isIdentifier(node.object) &&
    t.isIdentifier(node.property) &&
    state.namespaces.has(node.object.name) &&
    isImported(node.object.name) &&
    (node.property.name === "styled" || node.property.name === "css")
  ) {
    return node.property.name;
  }
  return null;
}

function unwrap(/** @type {t.Expression} */ node) {
  let current = node;
  while (
    t.isTSAsExpression(current) ||
    t.isTSSatisfiesExpression(current) ||
    t.isTSNonNullExpression(current) ||
    t.isTypeCastExpression(current) ||
    t.isParenthesizedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function isFunction(/** @type {t.Expression} */ node) {
  return t.isArrowFunctionExpression(node) || t.isFunctionExpression(node);
}

/** Expressions that can hold a function without looking like one. */
function mayBeFunction(/** @type {t.Expression} */ node) {
  return !(
    t.isLiteral(node) ||
    t.isBinaryExpression(node) ||
    t.isUnaryExpression(node) ||
    t.isUpdateExpression(node)
  );
}

/** The value of one interpolation. */
function buildInterpolation(
  /** @type {import("./babel").TemplateContext} */ {
    path,
    state,
    expressions,
    props,
  },
  /** @type {number} */ index,
  /** @type {boolean} */ insideText,
) {
  const expression = expressions[index];
  const inner = unwrap(expression);

  if (isFunction(inner)) {
    return t.callExpression(t.cloneNode(inner, true), [t.cloneNode(props)]);
  }

  // `${getColor}`: a function kept in a variable. The runtime calls it when
  // it is the whole value, but not once it is part of a string.
  if (insideText && mayBeFunction(inner)) {
    if (!state.resolveHelper) {
      state.resolveHelper =
        getProgram(path).scope.generateUidIdentifier("uiResolve");
      insertAtTop(
        path,
        state,
        /** @type {t.VariableDeclaration} */ (
          buildResolveHelper({
            NAME: t.cloneNode(state.resolveHelper),
          })
        ),
      );
    }
    return t.callExpression(t.cloneNode(state.resolveHelper), [
      t.cloneNode(expression, true),
      t.cloneNode(props),
    ]);
  }

  return t.cloneNode(expression, true);
}

/**
 * Turn a css-core value into an expression.
 * @returns {t.Expression}
 */
function buildValue(
  /** @type {unknown} */ value,
  /** @type {import("./babel").TemplateContext} */ context,
) {
  if (value instanceof Slot) {
    return buildInterpolation(context, value.index, false);
  }
  if (value instanceof SlotText) {
    /** @type {t.TemplateElement[]} */ const quasis = [];
    /** @type {t.Expression[]} */ const expressions = [];
    let text = "";
    const pushQuasi = (/** @type {boolean} */ tail) => {
      const raw = text.replace(/\\|`|\$\{/g, "\\$&");
      quasis.push(t.templateElement({ raw, cooked: text }, tail));
      text = "";
    };

    for (const part of value.parts) {
      if (typeof part === "number") {
        pushQuasi(false);
        expressions.push(buildInterpolation(context, part, true));
      } else {
        text += part;
      }
    }
    pushQuasi(true);
    return t.templateLiteral(quasis, expressions);
  }
  if (typeof value === "string") {
    return t.stringLiteral(value);
  }
  if (typeof value === "number") {
    return value < 0
      ? t.unaryExpression("-", t.numericLiteral(-value))
      : t.numericLiteral(value);
  }
  if (typeof value === "boolean") {
    return t.booleanLiteral(value);
  }
  if (Array.isArray(value)) {
    return t.arrayExpression(value.map((item) => buildValue(item, context)));
  }
  if (value && typeof value === "object") {
    return t.objectExpression(
      Object.entries(value).map(([key, nested]) =>
        t.objectProperty(toPropertyKey(key), buildValue(nested, context)),
      ),
    );
  }
  return t.identifier("undefined");
}

/**
 * Object with the interpolated values.
 * `css` is given for css`` templates, which normalize their values in place;
 * styled components normalize the whole object at render time.
 */
function buildDynamicStyle(
  /** @type {DynamicEntry[]} */ entries,
  /** @type {import("./babel").TemplateContext} */ context,
  /** @type {t.Expression | undefined} */ css = undefined,
) {
  const callCss = (
    /** @type {t.Expression} */ target,
    /** @type {string} */ method,
    /** @type {t.Expression[]} */ args,
  ) =>
    t.callExpression(
      t.memberExpression(t.cloneNode(target), t.identifier(method)),
      args,
    );

  const buildEntry = (
    /** @type {string} */ key,
    /** @type {DynamicEntry['value']} */ value,
    isPart = false,
  ) => {
    const expression = buildValue(value, context);
    if (!css) {
      return t.objectProperty(toPropertyKey(key), expression);
    }
    return isShorthand(key)
      ? t.spreadElement(
          callCss(css, "__normalizeStyleDeclaration", [
            t.stringLiteral(key),
            expression,
            ...(isPart ? [t.booleanLiteral(true)] : []),
          ]),
        )
      : t.objectProperty(
          toPropertyKey(key),
          callCss(css, "__normalizeStyleValue", [
            t.stringLiteral(key),
            expression,
          ]),
        );
  };

  // Styled components apply the shorthands of one object in order at render
  // time, but the ones in a css`` template are expanded in place.
  const needsOrder =
    hasMixin(entries) ||
    (css &&
      entries.length > 1 &&
      entries.some(({ key }) => key !== null && isShorthand(key)));

  if (!needsOrder) {
    return t.objectExpression(
      entries.map(({ key, value }) =>
        buildEntry(/** @type {string} */ (key), value),
      ),
    );
  }

  // Which properties these set is only known at render time, so one object
  // literal could keep a side that a later shorthand replaces.
  const target = css || addImport(context.path, context.state, "css", STYLED);
  return callCss(target, "__compose", [
    t.arrayExpression(
      entries.map(({ key, value }) =>
        key === null
          ? callCss(target, "__mixin", [
              buildValue(value, context),
              t.cloneNode(context.props),
            ])
          : t.objectExpression([buildEntry(key, value, true)]),
      ),
    ),
  ]);
}

const hasMixin = (/** @type {DynamicEntry[]} */ entries) =>
  entries.some(({ key }) => key === null);

/**
 * Name for the props parameter of the generated function. It must not capture
 * a variable of the same name that an interpolation reads from outside.
 */
function getPropsName(
  /** @type {NodePath<t.TaggedTemplateExpression>} */ path,
) {
  let captured = false;
  const outer = path.scope.getBinding("p");

  path.get("quasi").traverse({
    Identifier(identifier) {
      if (
        identifier.node.name === "p" &&
        identifier.isReferencedIdentifier() &&
        identifier.scope.getBinding("p") === outer
      ) {
        captured = true;
        identifier.stop();
      }
    },
  });

  return captured ? path.scope.generateUid("props") : "p";
}

/** Hoist the static declarations to a StyleSheet and return its name. */
function hoistStaticStyle(
  /** @type {import("./babel").TemplateContext} */ context,
  /** @type {Style} */ style,
) {
  const { path, state } = context;
  if (Object.keys(style).length === 0) {
    return null;
  }

  const styleSheet = addImport(path, state, "StyleSheet", "react-native");
  const { scope } = getProgram(path);
  /** @type {string} */ let name;
  do {
    name = `__ui${state.styleCounter++}`;
  } while (scope.hasBinding(name) || scope.hasGlobal(name));

  const createCall = t.callExpression(
    t.memberExpression(styleSheet, t.identifier("create")),
    [
      t.objectExpression([
        t.objectProperty(t.identifier("base"), buildValue(style, context)),
      ]),
    ],
  );
  t.addComment(createCall, "leading", "#__PURE__");

  const declaration = t.variableDeclaration("const", [
    t.variableDeclarator(t.identifier(name), createCall),
  ]);
  // Point at the template, so a style in a stack trace leads back to it.
  declaration.loc = createCall.loc = path.node.loc;
  insertAtTop(path, state, declaration);

  return t.identifier(name);
}

function parseQuasi(
  /** @type {NodePath<t.TaggedTemplateExpression>} */ path,
  /** @type {import("./babel").PluginState} */ state,
) {
  const { quasis } = path.node.quasi;
  const parsed = parseTemplate(
    joinTemplate(quasis.map(({ value }) => value.cooked ?? value.raw)),
  );

  for (const warning of parsed.warnings) {
    const { line, column } = path.node.loc?.start || {};
    console.warn(
      `[@crosstive/ui] ${state.filename || "unknown file"}${line ? `:${line}:${(column || 0) + 1}` : ""}: ${warning}.`,
    );
  }

  return parsed;
}

function compileCss(
  /** @type {NodePath<t.TaggedTemplateExpression>} */ path,
  /** @type {import("./babel").PluginState} */ state,
) {
  const parsed = parseQuasi(path, state);
  /** @type {import("./babel").TemplateContext} */ const context = {
    path,
    state,
    expressions: /** @type {t.Expression[]} */ (path.node.quasi.expressions),
    props: t.objectExpression([]),
  };
  const css = path.node.tag;
  const needsRuntime =
    hasMixin(parsed.dynamic) ||
    context.expressions.some((expression) => isFunction(unwrap(expression)));
  const dynamicStyle =
    parsed.dynamic.length > 0
      ? buildDynamicStyle(parsed.dynamic, context, css)
      : null;
  const styleId = hoistStaticStyle(context, parsed.static);

  /** @type {t.Expression} */ let compiled;
  if (dynamicStyle && needsRuntime) {
    // css`` has no props to give, so reading a theme here throws. The runtime
    // catches that and keeps the static part. It also lets a shorthand from a
    // mixin replace static sides.
    compiled = t.callExpression(
      t.memberExpression(t.cloneNode(css), t.identifier("__withStyles")),
      [
        t.objectExpression([
          ...styleReference(styleId),
          t.objectProperty(
            t.identifier("getDynamicPatch"),
            t.arrowFunctionExpression([], dynamicStyle),
          ),
        ]),
      ],
    );
  } else {
    const base = styleId && t.memberExpression(styleId, t.identifier("base"));
    compiled =
      base && dynamicStyle
        ? t.arrayExpression([base, dynamicStyle])
        : base || dynamicStyle || t.objectExpression([]);
  }

  compiled.loc = path.node.loc;
  path.replaceWith(compiled);
}

function styleReference(/** @type {t.Identifier | null} */ styleId) {
  return styleId
    ? [
        t.objectProperty(t.identifier("compiledStyles"), styleId),
        t.objectProperty(
          t.identifier("styleKeys"),
          t.arrayExpression([t.stringLiteral("base")]),
        ),
      ]
    : [];
}

/**
 * Rewrite the tag of a styled template to a factory expression, or return null
 * when the template is not one of ours:
 *
 *   styled(X)            -> styled(X)
 *   styled.View          -> styled(_View)
 *   <either>.attrs(...)  -> <factory>.attrs(...), any number of times
 *
 * @returns {t.CallExpression | null}
 */
function buildFactory(
  /** @type {t.Node} */ tag,
  /** @type {NodePath<t.TaggedTemplateExpression>} */ path,
  /** @type {import("./babel").PluginState} */ state,
) {
  if (t.isCallExpression(tag)) {
    if (resolveExport(tag.callee, path, state) === "styled") {
      return tag;
    }

    if (
      t.isMemberExpression(tag.callee) &&
      t.isIdentifier(tag.callee.property, { name: "attrs" })
    ) {
      const factory = buildFactory(tag.callee.object, path, state);
      return (
        factory &&
        t.callExpression(
          t.memberExpression(factory, t.identifier("attrs")),
          tag.arguments,
        )
      );
    }
    return null;
  }

  if (
    t.isMemberExpression(tag) &&
    !tag.computed &&
    t.isIdentifier(tag.property)
  ) {
    if (resolveExport(tag.object, path, state) === "styled") {
      return t.callExpression(t.cloneNode(tag.object), [
        addImport(path, state, tag.property.name, "react-native"),
      ]);
    }
    if (
      tag.property.name === "attrs" &&
      buildFactory(tag.object, path, state)
    ) {
      throw new Error(".attrs must be called before the template");
    }
  }

  return null;
}

function compileStyled(
  /** @type {NodePath<t.TaggedTemplateExpression>} */ path,
  /** @type {import("./babel").PluginState} */ state,
) {
  const factory = buildFactory(path.node.tag, path, state);
  if (!factory) {
    return;
  }

  const parsed = parseQuasi(path, state);
  const propsName = getPropsName(path);
  /** @type {import("./babel").TemplateContext} */ const context = {
    path,
    state,
    expressions: /** @type {t.Expression[]} */ (path.node.quasi.expressions),
    props: t.identifier(propsName),
  };

  /** @type {t.ObjectProperty[]} */ const metadata = [];
  if (parsed.dynamic.length > 0) {
    metadata.push(
      t.objectProperty(
        t.identifier("getDynamicPatch"),
        t.arrowFunctionExpression(
          [t.identifier(propsName)],
          buildDynamicStyle(parsed.dynamic, context),
        ),
      ),
    );
  }
  metadata.unshift(...styleReference(hoistStaticStyle(context, parsed.static)));

  // Keep the styled component contract intact. The runtime has a dedicated
  // static fast path while preserving attrs, as, refs, transient prop
  // filtering, and style extension metadata.
  const compiled = t.callExpression(
    t.memberExpression(factory, t.identifier("__withStyles")),
    [t.objectExpression(metadata)],
  );
  t.addComment(compiled, "leading", "#__PURE__");
  compiled.loc = path.node.loc;
  path.replaceWith(compiled);
}

/** @type {typeof import("./babel")} */
function crosstiveStyles() {
  return {
    name: "@crosstive/ui",

    visitor: {
      Program: {
        enter(_path, state) {
          state.localNames = new Map();
          state.namespaces = new Set();
          state.addedImports = new Map();
          state.resolveHelper = null;
          state.lastInserted = null;
          state.styleCounter = 0;
        },
      },

      ImportDeclaration(path, state) {
        if (!SOURCES.has(path.node.source.value)) {
          return;
        }

        for (const specifier of path.node.specifiers) {
          if (t.isImportNamespaceSpecifier(specifier)) {
            state.namespaces.add(specifier.local.name);
          } else if (t.isImportSpecifier(specifier)) {
            const { imported } = specifier;
            const name = t.isIdentifier(imported)
              ? imported.name
              : imported.value;
            if (name === "styled" || name === "css") {
              state.localNames.set(specifier.local.name, name);
            }
          }
        }
      },

      TaggedTemplateExpression(path, state) {
        const isCss = resolveExport(path.node.tag, path, state) === "css";

        try {
          if (isCss) {
            compileCss(path, state);
          } else {
            compileStyled(path, state);
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          throw path.buildCodeFrameError(
            `Cannot compile this ${isCss ? "css" : "styled"} template: ${detail}`,
          );
        }
      },
    },
  };
}

module.exports = crosstiveStyles;
