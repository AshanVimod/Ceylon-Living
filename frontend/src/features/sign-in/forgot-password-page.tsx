import type { Metadata } from "next";
import { Suspense } from "react";
import { Container } from "@/components/ui/section-heading";
import { personCheckKey } from "@/services/accounts";
import { ForgotPasswordForm } from "./auth-forms";

export const metadata: Metadata = { title: "Forgot your password", robots: { index: false } };

async function Form() {
  return <ForgotPasswordForm checkKey={await personCheckKey()} />;
}

export default function ForgotPasswordPage() {
  return (
    <Container className="pt-14">
      <Suspense fallback={<div className="mx-auto h-80 max-w-md" />}>
        <Form />
      </Suspense>
    </Container>
  );
}
