import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { connectDB, tenantScoped } from "@/lib/mongodb/client";
import { getTenantContext } from "@/lib/mongodb/tenantContext";
import { parsePackagingSuggestion } from "@/lib/inventory/packagingSuggest";

const InputZ = z.object({
  name: z.string().max(200),
  itemType: z.string().max(30),
  dosageForm: z.string().max(60),
  purchaseUnit: z.string().max(30),
  units: z.array(z.string().max(30)).min(1).max(60),
});

/** Asks Groq how an item is usually packed. Only the item's product details are sent; the key stays on the server. */
export const suggestPackagingFn = createServerFn({ method: "POST" })
  .validator((raw: unknown) => InputZ.parse(raw))
  .handler(tenantScoped(async ({ data }: { data: z.infer<typeof InputZ> }) => {
    if (!getTenantContext()?.tenantId) throw new Error("Please sign in again to use suggestions.");
    const key = process.env["GROQ_API_KEY"];
    if (!key) throw new Error("Suggestions are not set up: GROQ_API_KEY is missing on the server.");

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        reasoning_effort: "low",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You know how veterinary and human pharmacy products are packed in India. Reply with JSON only: " +
              '{"purchaseUnit":"","middleUnit":"","baseUnit":"","perPurchase":0,"basePerMiddle":0}. ' +
              "baseUnit is the smallest unit dispensed. middleUnit is empty unless there is one (such as Strip). " +
              "perPurchase is the number of middle units in one purchase unit, or of base units when there is no middle unit. " +
              "basePerMiddle is base units in one middle unit. Use 0 for a count you do not know. " +
              `Units must come from this list: ${data.units.join(", ")}. ` +
              "If a purchase unit is given, keep it.",
          },
          {
            role: "user",
            content: JSON.stringify({ item: data.name, type: data.itemType, dosageForm: data.dosageForm, purchaseUnit: data.purchaseUnit }),
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Suggestion service error (${res.status}). Try again or fill the fields yourself.`);

    const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    let answer: unknown = null;
    try {
      answer = JSON.parse(body.choices?.[0]?.message?.content ?? "");
    } catch {}
    const suggestion = parsePackagingSuggestion(answer, data.units);
    if (!suggestion) throw new Error("No clear suggestion for this item. Please fill the fields yourself.");
    return suggestion;
  }));
