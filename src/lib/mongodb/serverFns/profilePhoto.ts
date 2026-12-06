/** The signed-in user's own profile photo (shown on the dashboard welcome card). Stored on the user as a small data URI. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { connectDB, tenantScoped } from "@/lib/mongodb/client";
import { User } from "@/lib/mongodb/models/User";
import { getMeFn } from "./auth";

export const setMyAvatarFn = createServerFn({ method: "POST" })
  .validator((raw: unknown) =>
    z.object({ avatarUrl: z.string().max(300_000, "Photo is too large").refine((v) => v === "" || /^data:image\/(jpeg|png|webp);base64,/.test(v), "Not a valid image") }).parse(raw)
  )
  .handler(tenantScoped(async ({ data }): Promise<{ success: boolean }> => {
    const me = await getMeFn();
    if (!me) throw new Error("Your session has expired. Please sign in again.");
    await connectDB();
    // strict:false so the write works even while a running server still holds the older User schema
    const res = await User.updateOne(
      { _id: me.id },
      data.avatarUrl ? { $set: { avatarUrl: data.avatarUrl } } : { $unset: { avatarUrl: "" } },
      { strict: false },
    );
    if (!res.matchedCount) throw new Error("Account not found.");
    return { success: true };
  }));
