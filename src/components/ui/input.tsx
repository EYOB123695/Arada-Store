import { cn } from "@/lib/utils";

export const controlStyles =
  "h-12 w-full min-w-0 rounded-md border border-input bg-surface px-3.5 text-base placeholder:text-muted-foreground aria-invalid:border-destructive aria-invalid:border-2 disabled:opacity-60";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input className={cn(controlStyles, className)} {...props} />;
}
