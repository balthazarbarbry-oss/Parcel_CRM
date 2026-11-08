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

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

export async function login(formData: FormData) {
  const name = String(formData.get("name") ?? "");
  const password = String(formData.get("password") ?? "");

  const user = await prisma.user.findUnique({ where: { name } });
  const fail: (msg: string) => never = (msg) => redirect(`/login?error=${encodeURIComponent(msg)}`);
  if (!user) fail("Identifiants incorrects");
  // Après MAX_FAILED_LOGINS échecs d'affilée, le compte est bloqué LOCK_MINUTES (même avec le bon mot de passe) : pas de force brute.
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    fail(`Trop d'essais : réessaie dans ${Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000)} min`);
  }
  if (!verifyPassword(password, user.passwordHash)) {
    const failed = user.failedLogins + 1;
    const locked = failed >= MAX_FAILED_LOGINS;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLogins: locked ? 0 : failed, lockedUntil: locked ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null },
    });
    fail(locked ? `Trop d'essais : compte bloqué ${LOCK_MINUTES} min` : "Identifiants incorrects");
  }
  if (user.failedLogins || user.lockedUntil) await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });

  const { token, maxAge } = await createSessionToken({
    uid: user.id,
    name: user.name,
    displayName: user.displayName,
    role: user.role,
    prospects: user.prospects,
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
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
