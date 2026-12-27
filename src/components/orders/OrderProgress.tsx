import { DELIVERY_STEPS, formatDateTime, STATUS_LABELS } from "@/lib/orders";
import type { Order } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Where the order is on its way. The diamonds are the ones of the woven strip, filled in one by one. */
export default function OrderProgress({ order }: { order: Order }) {
  const reached = DELIVERY_STEPS.findIndex((step) => step === order.status);
  return (
    <ol aria-label="Progress" className="grid gap-y-0 sm:grid-cols-4">
      {DELIVERY_STEPS.map((step, index) => {
        const at = order.history.findLast(({ status }) => status === step)?.at;
        const isDone = index <= reached;
        return (
          <li
            key={step}
            aria-current={index === reached ? "step" : undefined}
            className="relative flex gap-4 pb-8 last:pb-0 sm:block sm:pb-0"
          >
            {index > 0 && (
              // Joins this diamond to the one before it: upwards on a phone, to the left on a wide screen.
              <span
                aria-hidden="true"
                className={cn(
                  "absolute left-[0.6875rem] -top-8 h-9 w-0.5 sm:top-[0.6875rem] sm:-left-full sm:ml-6 sm:h-0.5 sm:w-[calc(100%-1.5rem)]",
                  isDone ? "bg-primary" : "bg-input",
                )}
              />
            )}
            <span
              aria-hidden="true"
              className={cn("relative grid size-6 shrink-0 rotate-45 scale-75 place-items-center rounded-[2px] border-2", isDone ? "border-primary bg-primary" : "border-input")}
            >
              {isDone && <span className="size-2 bg-sign dark:bg-primary-foreground" />}
            </span>
            <div className="sm:mt-3 sm:pr-4">
              <p className={cn(isDone ? "font-semibold" : "text-muted-foreground")}>{STATUS_LABELS[step]}</p>
              <p className="text-sm text-muted-foreground">{isDone && at ? formatDateTime(at) : "Not yet"}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
