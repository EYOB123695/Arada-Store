"use client";

import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

interface QuantityStepperProps {
  value: number;
  max: number;
  onChange: (value: number) => void;
  /** Product name, so each button says what it changes. */
  label: string;
  size?: "default" | "lg";
}

export default function QuantityStepper({ value, max, onChange, label, size = "default" }: QuantityStepperProps) {
  const button = "grid h-full w-11 place-content-center rounded-md hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div
      role="group"
      aria-label={`Quantity of ${label}`}
      className={cn("inline-flex items-center rounded-md border border-input bg-surface", size === "lg" ? "h-13" : "h-11")}
    >
      <button type="button" className={button} disabled={value <= 1} onClick={() => onChange(value - 1)} aria-label={`One less ${label}`}>
        <Minus aria-hidden="true" className="size-4" />
      </button>
      <output className="min-w-7 text-center font-semibold tabular-nums">{value}</output>
      <button type="button" className={button} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`One more ${label}`}>
        <Plus aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
