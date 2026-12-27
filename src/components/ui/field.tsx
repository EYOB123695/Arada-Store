import { useId } from "react";
import { controlStyles, Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface FieldTexts {
  label: string;
  hint?: string;
  error?: string;
}

interface ControlProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

/** Links a label, a hint and an error to one control, so screen readers announce them together. */
function FieldFrame({ label, hint, error, children }: FieldTexts & { children: (props: ControlProps) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block font-semibold">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? `${id}-error` : hint ? `${id}-hint` : undefined,
      })}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-sm text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function Field({ label, hint, error, ...props }: Omit<React.ComponentProps<"input">, "id"> & FieldTexts) {
  return (
    <FieldFrame label={label} hint={hint} error={error}>
      {(control) => <Input {...control} {...props} />}
    </FieldFrame>
  );
}

export function SelectField({ label, hint, error, className, ...props }: Omit<React.ComponentProps<"select">, "id"> & FieldTexts) {
  return (
    <FieldFrame label={label} hint={hint} error={error}>
      {(control) => <select {...control} className={cn(controlStyles, className)} {...props} />}
    </FieldFrame>
  );
}
