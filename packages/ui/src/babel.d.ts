import type { NodePath, PluginObj, PluginPass } from "@babel/core";
import type * as t from "@babel/types";

/**
 * Compiles `styled` and `css` templates while the app is bundled. Add
 * `"@crosstive/ui/babel"` to `plugins` in babel.config.js.
 */
declare function crosstiveStyles(): PluginObj<crosstiveStyles.PluginState>;

declare namespace crosstiveStyles {
  type StyledExport = "styled" | "css";

  interface PluginState extends PluginPass {
    /** What the names `import { styled, css }` bound stand for. */
    localNames: Map<string, StyledExport>;
    /** The names of `import * as ui`. */
    namespaces: Set<string>;
    /** Imports this plugin added, by `source:name`. */
    addedImports: Map<string, t.Identifier>;
    /** The helper that calls a value that is a function. */
    resolveHelper: t.Identifier | null;
    /** The last statement this plugin put at the top of the file. */
    lastInserted: NodePath | null;
    styleCounter: number;
  }

  interface TemplateContext {
    path: NodePath<t.TaggedTemplateExpression>;
    state: PluginState;
    expressions: t.Expression[];
    /** What function interpolations are called with. */
    props: t.Expression;
  }
}

export = crosstiveStyles;
