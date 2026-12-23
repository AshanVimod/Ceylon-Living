import type { Metadata } from "next";
import { Suspense } from "react";
import { Container } from "@/components/ui/section-heading";
import { personCheckKey } from "@/services/accounts";
import { safeNextPath } from "@/services/session";
import { RegisterForm } from "./auth-forms";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };

async function Register({ searchParams }: { searchParams: PageProps<"/register">["searchParams"] }) {
  const { seller, next } = await searchParams;
  const isSeller = seller === "1";
  // The seller path continues to the application form once the person has an account.
  const nextPath = safeNextPath(next, isSeller ? "/sell/apply" : "/account");
  return <RegisterForm seller={isSeller} next={nextPath} checkKey={await personCheckKey()} />;
}

export default function RegisterPage(props: PageProps<"/register">) {
  return (
    <Container className="pt-14">
      <Suspense fallback={<div className="mx-auto h-96 max-w-md" />}>
        <Register searchParams={props.searchParams} />
      </Suspense>
    </Container>
  );
}
