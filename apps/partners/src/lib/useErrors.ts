import { useRef, useState } from 'react';

type Errors = Record<string, string>;

/** Messages under the boxes. One goes away as soon as its box is changed, so a filled box never still says "Enter…". */
export function useErrors(values: object): [Errors, (e: Errors) => void] {
  const [errors, setErrors] = useState<Errors>({});
  const at = useRef({ errors, values: values as Record<string, unknown> });
  if (at.current.errors !== errors) at.current = { errors, values: values as Record<string, unknown> };
  const now = values as Record<string, unknown>;
  return [Object.fromEntries(Object.entries(errors).filter(([k]) => Object.is(now[k], at.current.values[k]))), setErrors];
}
