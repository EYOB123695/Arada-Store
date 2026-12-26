"use client";

import { useState } from "react";
import { Field } from "@/components/ui/field";

export default function PasswordField(props: Omit<React.ComponentProps<typeof Field>, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Field {...props} type={visible ? "text" : "password"} />
      <button
        type="button"
        aria-label={`${visible ? "Hide" : "Show"} ${props.label.toLowerCase()}`}
        onClick={() => setVisible(!visible)}
        className="absolute -top-1.5 right-0 rounded-sm px-1 py-1.5 underline underline-offset-4"
      >
        {visible ? "Hide" : "Show"}
      </button>
    </div>
  );
}
