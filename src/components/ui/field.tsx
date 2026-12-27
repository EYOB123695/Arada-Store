import { useId } from "react";
import { Input } from "@/components/ui/input";

type FieldProps = Omit<React.ComponentProps<"input">, "id"> & {
  label: string;
  hint?: string;
  error?: string;
};

/** A labelled input. Its hint and error are linked to it, so screen readers announce them. */
export function Field({ label, hint, error, ...props }: FieldProps) {
  const id = useId();
  const description = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block font-semibold">
        {label}
      </label>
      <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={description || undefined} {...props} />
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
