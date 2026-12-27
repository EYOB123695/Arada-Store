"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import PasswordField from "@/components/auth/PasswordField";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { ApiProblem, callApi } from "@/lib/browser-api";
import type { User } from "@/lib/types";
import { useSessionStore } from "@/store/useSessionStore";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your name."),
  email: z.email("Enter an email address such as name@example.com."),
  password: z.string().min(10, "Use at least 10 characters."),
});

type RegisterValues = z.infer<typeof schema>;

export default function RegisterForm({ next }: { next: string }) {
  const router = useRouter();
  const setUser = useSessionStore((state) => state.setUser);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState, setError: setFieldError } = useForm<RegisterValues>({ resolver: zodResolver(schema) });
  const { errors, isSubmitting } = formState;

  async function createAccount(values: RegisterValues) {
    setError(null);
    try {
      setUser((await callApi<{ user: User }>("POST", "/auth/register", values)).user);
      router.push(next);
      router.refresh();
    } catch (problem) {
      if (problem instanceof ApiProblem && problem.code === "validation_failed") {
        for (const { field, message } of problem.details as { field: keyof RegisterValues; message: string }[]) {
          setFieldError(field, { message });
        }
      } else {
        setError(problem instanceof ApiProblem ? problem.message : "The account was not created. Try again.");
      }
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(createAccount)} className="space-y-6">
      {error && <Notice>{error}</Notice>}
      <Field label="Name" autoComplete="name" error={errors.name?.message} {...register("name")} />
      <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
      <PasswordField
        label="Password"
        autoComplete="new-password"
        hint="At least 10 characters. A few random words work well."
        error={errors.password?.message}
        {...register("password")}
      />
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? "Creating account…" : "Create account"}
      </Button>
      <p>
        Already have an account?{" "}
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-semibold underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </form>
  );
}
