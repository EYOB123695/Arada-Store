import { cn } from "@/lib/utils";

/** A short message about something that went wrong or needs attention. Read out as soon as it appears. */
export function Notice({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      role="alert"
      className={cn("rounded-md border-2 border-destructive bg-surface px-4 py-3 font-medium", className)}
      {...props}
    />
  );
}
