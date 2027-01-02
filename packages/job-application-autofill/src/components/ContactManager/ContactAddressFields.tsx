import { useEffect, useMemo, useState } from "react";
import CreatableSelect from "react-select/creatable";
import { getCountries, getStatesByShort, getCities } from "countrycitystatejson/client";
import type { Contact } from "@moyarich/resume";
import "./ContactAddressFields.css";

type Option = { label: string; value: string };

const same = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

const countryOptions: Option[] = getCountries()
  .map(({ name, shortName }) => ({ label: name?.trim() || shortName, value: shortName }))
  .sort((a, b) => a.label.localeCompare(b.label));

function selected(options: Option[], value: string): Option | null {
  if (!value.trim()) return null;
  return options.find((option) => same(option.label, value) || same(option.value, value)) ??
    { value, label: value };
}

export function ContactAddressFields({
  contact,
  onChange,
  disabled,
}: {
  contact: Contact;
  onChange: (patch: Partial<Contact>) => void;
  disabled?: boolean;
}) {
  const country = countryOptions.find(
    (option) => same(option.label, contact.country ?? "") ||
      same(option.value, contact.country ?? ""),
  );
  const states = useMemo<Option[]>(() => {
    if (!country) return [];
    return (getStatesByShort(country.value) ?? [])
      .map((name) => ({ label: name, value: name }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [country?.value]);
  const state = states.find(
    (option) => same(option.label, contact.state ?? "") ||
      same(option.value, contact.state ?? ""),
  );
  const countryCode = country?.value;
  const stateName = state?.value;
  const [cityData, setCityData] = useState<{ key: string; options: Option[] }>({ key: "", options: [] });
  const cityKey = JSON.stringify([countryCode, stateName]);
  useEffect(() => {
    if (!countryCode || !stateName) return;
    let cancelled = false;
    void getCities(countryCode, stateName)
      .then((names) => {
        if (!cancelled) setCityData({
          key: cityKey,
          options: [...new Set(names ?? [])].sort((a, b) => a.localeCompare(b)).map((name) => ({ label: name, value: name })),
        });
      })
      .catch(() => {
        if (!cancelled) setCityData({ key: cityKey, options: [] });
      });
    return () => { cancelled = true; };
  }, [countryCode, stateName, cityKey]);
  const cities = cityData.key === cityKey ? cityData.options : [];

  const common = {
    isClearable: true,
    isDisabled: disabled,
    classNamePrefix: "contact-location-select",
    menuPortalTarget: undefined,
    noOptionsMessage: () => "No matches. Type a custom value.",
  };

  return (
    <fieldset className="contact-address-section">
      <legend>Address</legend>
      <p className="contact-address-help">
        Search for a country, state or city, or enter a custom value.
        Street address and postal code are entered manually.
      </p>
      <div className="contact-management-fields contact-address-fields">
        <label htmlFor="contact-address-line-1">
          Street address
          <input
            id="contact-address-line-1"
            autoComplete="address-line1"
            disabled={disabled}
            value={contact.addressLine1 ?? ""}
            onChange={(event) => onChange({ addressLine1: event.target.value })}
          />
        </label>
        <label htmlFor="contact-address-line-2">
          Address line 2
          <input
            id="contact-address-line-2"
            autoComplete="address-line2"
            disabled={disabled}
            value={contact.addressLine2 ?? ""}
            onChange={(event) => onChange({ addressLine2: event.target.value })}
          />
        </label>
        <div className="contact-address-select-field">
          <label htmlFor="contact-country">Country</label>
          <CreatableSelect<Option, false>
            {...common}
            inputId="contact-country"
            placeholder="Search or enter country"
            options={countryOptions}
            value={selected(countryOptions, contact.country ?? "")}
            onChange={(option) =>
              onChange({ country: option?.label ?? "", state: "", city: "" })
            }
            formatCreateLabel={(value) => `Use "${value}"`}
          />
        </div>
        <div className="contact-address-select-field">
          <label htmlFor="contact-state">State or region</label>
          <CreatableSelect<Option, false>
            {...common}
            inputId="contact-state"
            placeholder="Search or enter state / region"
            options={states}
            value={selected(states, contact.state ?? "")}
            onChange={(option) => onChange({ state: option?.label ?? "", city: "" })}
            formatCreateLabel={(value) => `Use "${value}"`}
          />
        </div>
        <div className="contact-address-select-field">
          <label htmlFor="contact-city">City</label>
          <CreatableSelect<Option, false>
            {...common}
            inputId="contact-city"
            placeholder="Search or enter city"
            options={cities}
            value={selected(cities, contact.city ?? "")}
            onChange={(option) => onChange({ city: option?.label ?? "" })}
            formatCreateLabel={(value) => `Use "${value}"`}
          />
        </div>
        <label htmlFor="contact-postal-code">
          Postal code
          <input
            id="contact-postal-code"
            autoComplete="postal-code"
            disabled={disabled}
            value={contact.postalCode ?? ""}
            onChange={(event) => onChange({ postalCode: event.target.value })}
          />
        </label>
      </div>
    </fieldset>
  );
}
