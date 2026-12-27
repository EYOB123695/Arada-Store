import type { Metadata } from "next";
import AuthPage from "@/components/auth/AuthPage";
import LoginForm from "@/components/auth/LoginForm";
import { safePath } from "@/lib/safe-path";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = safePath((await searchParams).next);
  return (
    <AuthPage title="Sign in" photo={{ src: "/products/whole-bean-coffee-500g.webp" }}>
      <LoginForm next={next} />
    </AuthPage>
  );
}
