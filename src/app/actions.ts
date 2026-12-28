"use server";
import { cookies } from "next/headers";
import { STAFF, STAFF_COOKIE } from "@/lib/core/actors";

/** Demo only: chooses which staff member to act as. */
export async function switchRole(form: FormData): Promise<void> {
  const person = STAFF.find(({ id }) => id === form.get("staff"));
  if (person) (await cookies()).set(STAFF_COOKIE, person.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
}
