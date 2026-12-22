import type { Metadata } from "next";
import { Container } from "@/components/ui/section-heading";
import { ForgotPasswordForm } from "./auth-forms";

export const metadata: Metadata = { title: "Forgot your password", robots: { index: false } };

export default function ForgotPasswordPage() {
  return (
    <Container className="pt-14">
      <ForgotPasswordForm />
    </Container>
  );
}
