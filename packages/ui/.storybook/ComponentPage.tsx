import {
  Canvas,
  Controls,
  Description,
  DocsContext,
  Heading,
  Markdown,
  Source,
  Subheading,
  Title,
} from "@storybook/addon-docs/blocks";
import { Fragment, useContext, type ReactElement } from "react";

// The docs site prints the same tables; `bun run generate` writes them.
import reference from "../../docs/src/generated/ui.json";

type Field = {
  name: string;
  type: string;
  required: boolean;
  default?: string;
  description: string;
};
type Component = {
  entry: string;
  tables: { name: string; description: string; props: Field[] }[];
};

const components: Record<string, Component | undefined> = reference.components;

/** The examples as text, by the name of their component; see main.ts. */
declare const __UI_EXAMPLES__: Record<string, string>;

/** `useUI` opens these, so an app imports that. */
const OPENED = ["ActionSheet", "AlertDialog", "Snackbar"];

/** A comment as the table prints it: `code` between backticks. */
function Comment({ children }: { children: string }): ReactElement {
  return (
    <>
      {children
        .split("`")
        .map((part, index) =>
          index % 2 === 1 ? <code key={index}>{part}</code> : part,
        )}
    </>
  );
}

function FieldTable({ fields }: { fields: Field[] }): ReactElement {
  return (
    <table className="ui-fields sb-unstyled">
      <thead>
        <tr>
          <th>Name</th>
          <th>Type</th>
          <th>Description</th>
        </tr>
      </thead>
      <tbody>
        {fields.map((field) => (
          <tr key={field.name}>
            <td>
              <code>{field.name}</code>
              {field.required ? <span title="Required">*</span> : null}
            </td>
            <td>
              <code>{field.type}</code>
            </td>
            <td>
              <Comment>{field.description}</Comment>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The page of one component: what it is, how to import it, an example to copy,
 * its variants, what it does for assistive technology, then every prop.
 */
export function ComponentPage(): ReactElement {
  const stories = useContext(DocsContext)
    .componentStories()
    .filter((story) => story.tags.includes("autodocs"));
  const usage = stories.find((story) => story.name === "Usage");
  const [first, ...rest] = stories.filter((story) => story !== usage);
  const { parameters, title } = first ?? usage ?? {};
  const name = title?.split("/").pop() ?? "";
  const component = components[name];
  const imported = OPENED.includes(name) ? "useUI" : name;
  const accessibility: unknown = parameters?.docs?.accessibility;
  // The first story carries the controls, at the end of the page.
  const variants = component ? rest : [first, ...rest].filter(Boolean);

  return (
    <>
      <Title />
      <Description />
      {component ? (
        <>
          <Heading>Import</Heading>
          <Source
            code={`import { ${imported} } from "${component.entry}";`}
            dark
            language="tsx"
          />
        </>
      ) : null}
      {usage ? (
        <>
          <Heading>Usage</Heading>
          <Description of={usage.moduleExport} />
          <Canvas
            of={usage.moduleExport}
            source={{ code: __UI_EXAMPLES__[name], language: "tsx" }}
            sourceState="shown"
          />
        </>
      ) : null}
      {variants.length > 0 ? <Heading>Examples</Heading> : null}
      {variants.map((story) => (
        <Fragment key={story.id}>
          <Subheading>{story.name}</Subheading>
          <Description of={story.moduleExport} />
          <Canvas of={story.moduleExport} />
        </Fragment>
      ))}
      {typeof accessibility === "string" ? (
        <>
          <Heading>Accessibility</Heading>
          <Markdown>{accessibility}</Markdown>
        </>
      ) : null}
      {component && first ? (
        <>
          <Heading>Playground</Heading>
          <Description of={first.moduleExport} />
          <Canvas of={first.moduleExport} />
          <Controls of={first.moduleExport} />
          <Heading>Reference</Heading>
          {component.tables.map((table) => (
            <Fragment key={table.name}>
              <Subheading>{table.name}</Subheading>
              <Markdown>{table.description}</Markdown>
              <FieldTable fields={table.props} />
            </Fragment>
          ))}
        </>
      ) : null}
    </>
  );
}
