"use client";

import { useState } from "react";
import { Field, TextArea } from "@/components/forms/fields";
import { useHydrated } from "@/lib/use-hydrated";
import { contactMessage, whatsappLink } from "@/lib/whatsapp";

/** Opens WhatsApp with the message already written, like an order. Nothing is stored here. */
export function ContactForm({ number }: { number: string }) {
  const [link, setLink] = useState<string>();
  const [invalid, setInvalid] = useState<string[]>([]);
  const hydrated = useHydrated();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const missing = ["name", "message"].filter((key) => !values[key]?.trim());
    setInvalid(missing);
    if (missing.length) {
      form.querySelector<HTMLElement>(`[name=${missing[0]}]`)?.focus();
      return;
    }
    const url = whatsappLink(
      number,
      contactMessage({ name: values.name!, order: values.order ?? "", message: values.message! }),
    );
    setLink(url);
    window.open(url, "_blank", "noopener");
  }

  return (
    <form
      method="post" // POST, so nothing typed reaches the address bar if it is sent before the page is ready
      onSubmit={onSubmit}
      noValidate
      className="space-y-5"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Your name"
          name="name"
          autoComplete="name"
          maxLength={80}
          required
          error={invalid.includes("name") ? "Enter your name." : undefined}
        />
        <Field label="Order number" name="order" maxLength={20} helper="Optional. For example CM-2026-000123" />
      </div>
      <TextArea
        label="Message"
        name="message"
        required
        maxLength={1000}
        error={invalid.includes("message") ? "Write your message." : undefined}
      />
      <button
        type="submit"
        disabled={!hydrated}
        className="inline-flex min-h-12 items-center rounded-full bg-forest px-7 py-2 font-semibold text-paper transition-[background-color,transform] hover:bg-forest-deep active:scale-[0.98] disabled:opacity-60"
      >
        Continue on WhatsApp
      </button>
      {link ? (
        <p role="status" className="rounded-md bg-sage px-4 py-3 text-sm">
          Press Send in WhatsApp to send us your message.{" "}
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline underline-offset-4"
          >
            WhatsApp didn’t open?
          </a>
        </p>
      ) : null}
    </form>
  );
}
