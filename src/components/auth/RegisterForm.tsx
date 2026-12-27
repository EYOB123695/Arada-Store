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
import { platziRegister } from "@/lib/platzi-auth";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your name."),
  email: z.email("Enter an email address such as name@example.com."),
  password: z.string().min(10, "Use at least 10 characters."),
});

type RegisterValues = z.infer<typeof schema>;

export default function RegisterForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<RegisterValues>({ resolver: zodResolver(schema) });
  const { errors, isSubmitting } = formState;

  async function createAccount(values: RegisterValues) {
    setError(null);
    try {
      await platziRegister(values);
      router.push("/login");
    } catch {
      setError("The account was not created. This email may already have one, so try signing in.");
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
        <Link href="/login" className="font-semibold underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </form>
  );
}
