import { useId } from "react";
import { cn } from "@/lib/utils";

/** The woven border (tibeb) from the hem of a habesha dress. Decoration only. */
export default function Tibeb({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg aria-hidden="true" className={cn("block h-6 w-full", className)}>
      <defs>
        <pattern id={id} width="48" height="24" patternUnits="userSpaceOnUse">
          <rect width="48" height="24" fill="#0f4d3f" />
          <path d="M0 12 12 0h24l12 12-12 12H12z" fill="#ffffff" />
          <path d="M6 12 15 3h18l9 9-9 9H15z" fill="#b3261e" />
          <path d="m24 4 8 8-8 8-8-8z" fill="#f5b800" />
          <path d="m24 9 3 3-3 3-3-3z" fill="#0f4d3f" />
        </pattern>
      </defs>
      <rect width="100%" height="24" fill={`url(#${id})`} />
    </svg>
  );
}
