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
  return (
    <fieldset className="schema-object" disabled={disabled}>
      {title && <legend>{title}</legend>}
      {description && <p className="schema-object-description">{description}</p>}
      <div className="schema-object-grid">
        {properties.map((property) => (
          <div key={property.name} className="schema-property" hidden={property.hidden}>
            {property.content}
          </div>
        ))}
      </div>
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
