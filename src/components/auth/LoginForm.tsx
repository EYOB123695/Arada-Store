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
  email: z.email("Enter an email address such as name@example.com."),
  password: z.string().min(1, "Enter your password."),
});

type LoginValues = z.infer<typeof schema>;

export default function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const setUser = useSessionStore((state) => state.setUser);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<LoginValues>({ resolver: zodResolver(schema) });
  const { errors, isSubmitting } = formState;

  async function signIn(values: LoginValues) {
    setError(null);
    try {
      setUser((await callApi<{ user: User }>("POST", "/auth/login", values)).user);
      router.push(next);
      router.refresh();
    } catch (problem) {
      setError(problem instanceof ApiProblem ? problem.message : "Signing in did not work. Try again.");
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(signIn)} className="space-y-6">
      {error && <Notice>{error}</Notice>}
      <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
      <PasswordField label="Password" autoComplete="current-password" error={errors.password?.message} {...register("password")} />
      <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? "Signing in…" : "Sign in"}
      </Button>
      <p>
        New here?{" "}
        <Link href={`/register?next=${encodeURIComponent(next)}`} className="font-semibold underline underline-offset-4">
          Create an account
        </Link>
      </p>
    </form>
  );
}
