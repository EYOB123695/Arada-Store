import type { Metadata } from "next";
import AuthPage from "@/components/auth/AuthPage";
import RegisterForm from "@/components/auth/RegisterForm";

export const metadata: Metadata = { title: "Create an account" };

export default function RegisterPage() {
  return (
    <AuthPage title="Create an account" photo={{ src: "/products/stoneware-cup-set.webp" }}>
      <RegisterForm />
    </AuthPage>
  );
}
