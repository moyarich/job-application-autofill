import Form, { type FormProps } from "@rjsf/core";
import type { RJSFSchema, StrictRJSFSchema, FormContextType } from "@rjsf/utils";
import "./SchemaForm.css";

/** Native RJSF controls with the shared application form layout. */
export function SchemaForm<T = unknown, S extends StrictRJSFSchema = RJSFSchema, F extends FormContextType = FormContextType>({
  className,
  ...props
}: FormProps<T, S, F>) {
  return <Form<T, S, F> {...props} className={["schema-form", className].filter(Boolean).join(" ")} />;
}
