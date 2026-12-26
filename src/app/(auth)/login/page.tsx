import type { Metadata } from "next";
import AuthPage from "@/components/auth/AuthPage";
import LoginForm from "@/components/auth/LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <AuthPage title="Sign in" photo={{ src: "/products/whole-bean-coffee-500g.webp" }}>
      <LoginForm />
    </AuthPage>
  );
}
