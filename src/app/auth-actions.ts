"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { createSessionToken, SESSION_COOKIE } from "@/lib/session";

const slugify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

export async function setupAccounts(formData: FormData) {
  if ((await prisma.user.count()) > 0) {
    redirect("/login");
  }

  const entries = [1, 2].map((i) => ({
    displayName: String(formData.get(`name${i}`) ?? "").trim(),
    password: String(formData.get(`password${i}`) ?? ""),
  }));

  for (const e of entries) {
    if (!e.displayName || e.password.length < 4) {
      redirect(`/login?error=${encodeURIComponent("Renseigne un prénom et un mot de passe d'au moins 4 caractères pour les deux comptes")}`);
    }
  }
  const names = entries.map((e) => slugify(e.displayName));
  if (names[0] === names[1] || !names[0] || !names[1]) {
    redirect(`/login?error=${encodeURIComponent("Choisis deux prénoms différents")}`);
  }

  await prisma.user.createMany({
    data: entries.map((e, i) => ({
      name: names[i],
      displayName: e.displayName,
      passwordHash: hashPassword(e.password),
    })),
  });

  redirect("/login?setup=done");
}

export async function login(formData: FormData) {
  const name = String(formData.get("name") ?? "");
  const password = String(formData.get("password") ?? "");

  const user = await prisma.user.findUnique({ where: { name } });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    redirect(`/login?error=${encodeURIComponent("Identifiants incorrects")}`);
  }

  const { token, maxAge } = await createSessionToken({
    uid: user.id,
    name: user.name,
    displayName: user.displayName,
    role: user.role,
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge,
  });
  redirect("/");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
