import type { Metadata } from "next";
import AuthPage from "@/components/auth/AuthPage";
import RegisterForm from "@/components/auth/RegisterForm";
import { safePath } from "@/lib/safe-path";

export const metadata: Metadata = { title: "Create an account" };

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const next = safePath((await searchParams).next);
  return (
    <AuthPage title="Create an account" photo={{ src: "/products/stoneware-cup-set.webp" }}>
      <RegisterForm next={next} />
    </AuthPage>
  );
}
