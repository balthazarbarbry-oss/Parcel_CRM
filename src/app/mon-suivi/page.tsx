// « Suivi » des Sales (profils restreints) : leur page d'accueil « / » les envoie sur les Listes (proxy.ts), leur Suivi reste ici.
export { default } from "@/app/(home)/page";
export const metadata = { title: "Ma journée" };

export const dynamic = "force-dynamic";
