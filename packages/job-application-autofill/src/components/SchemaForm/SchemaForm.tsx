import Form, { getDefaultRegistry, type FormProps } from "@rjsf/core";
import type { RJSFSchema, StrictRJSFSchema, FormContextType, ObjectFieldTemplateProps } from "@rjsf/utils";
import "./SchemaForm.css";

function ObjectLayout<T, S extends StrictRJSFSchema, F extends FormContextType>({
  ...props
}: ObjectFieldTemplateProps<T, S, F>) {
  const { title, description, properties, disabled, schema } = props;
  if (schema.additionalProperties) {
    const DefaultObject = getDefaultRegistry<T, S, F>().templates.ObjectFieldTemplate;
    return <DefaultObject {...props} />;
  }
  const configured = props.uiSchema?.["ui:options"]?.groups as {
    title: string;
    fields: string[];
    when?: { field: string; equals: string };
  }[] | undefined;
  const remaining = new Map(properties.map((property) => [property.name, property]));
  const data = (props.formData ?? {}) as Record<string, unknown>;
  // Hide tenant-specific fields from the fallback group when the tenant differs.
  const conditionalFields = new Set(
    (configured ?? []).filter((group) => group.when).flatMap((group) => group.fields),
  );
  const groups = (configured ?? [])
    .filter(({ when }) => !when || data[when.field] === when.equals)
    .map(({ title, fields }) => ({
      title,
      properties: fields.flatMap((name) => {
        const property = remaining.get(name);
        remaining.delete(name);
        return property ? [property] : [];
      }),
    }));
  groups.push({
    title: "",
    properties: [...remaining.values()].filter(
      (property) => !conditionalFields.has(property.name),
    ),
  });
  return (
    <fieldset className="schema-object" disabled={disabled}>
      {title && <legend>{title}</legend>}
      {description && <p className="schema-object-description">{description}</p>}
      {groups.filter((group) => group.properties.some((property) => !property.hidden)).map((group, index) => (
        <section className="schema-group" key={index}>
          {group.title && <h3 className="schema-group-heading">{group.title}</h3>}
          <div className="schema-object-grid">
            {group.properties.map((property) => (
              <div key={property.name} className="schema-property" hidden={property.hidden}>{property.content}</div>
            ))}
          </div>
        </section>
      ))}
    </fieldset>
  );
}

/** Shared native RJSF theme, with explicit object layout rather than Bootstrap grid assumptions. */
export function SchemaForm<T = unknown, S extends StrictRJSFSchema = RJSFSchema, F extends FormContextType = FormContextType>({
  className,
  templates,
  ...props
}: FormProps<T, S, F>) {
  return (
    <Form<T, S, F>
      {...props}
      templates={{ ObjectFieldTemplate: ObjectLayout<T, S, F>, ...templates }}
      className={["schema-form", className].filter(Boolean).join(" ")}
    />
  );
}
