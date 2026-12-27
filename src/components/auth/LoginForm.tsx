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
import { platziLogin } from "@/lib/platzi-auth";

const schema = z.object({
  email: z.email("Enter an email address such as name@example.com."),
  password: z.string().min(1, "Enter your password."),
});

type LoginValues = z.infer<typeof schema>;

export default function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<LoginValues>({ resolver: zodResolver(schema) });
  const { errors, isSubmitting } = formState;

  async function signIn(values: LoginValues) {
    setError(null);
    try {
      const tokens = await platziLogin(values);
      localStorage.setItem("platzi_access_token", tokens.access_token);
      localStorage.setItem("platzi_refresh_token", tokens.refresh_token);
      window.dispatchEvent(new Event("arada-auth"));
      router.push("/profile");
    } catch {
      setError("That email and password do not match an account. Check both and try again.");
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
        <Link href="/register" className="font-semibold underline underline-offset-4">
          Create an account
        </Link>
      </p>
    </form>
  );
}
