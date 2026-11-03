import { redirect } from "next/navigation";
import { currentUser } from "@/lib/currentUser";
import { crmPublicUrl, extensionTokenInfo } from "@/lib/extensionAuth";
import { ExtensionSetup } from "@/components/ExtensionSetup";

export const metadata = { title: "Extension LinkedIn" };

export const dynamic = "force-dynamic";

/** Extension LinkedIn pour tout le monde, profils restreints compris (qui n'ont pas Gestion) : installation et clé personnelle. */
export default async function ExtensionPage() {
  const me = await currentUser();
  if (!me) redirect("/login");
  const [crmUrl, active] = await Promise.all([crmPublicUrl(), extensionTokenInfo(me.uid)]);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Extension LinkedIn</h1>
      <ExtensionSetup crmUrl={crmUrl} active={active} admin={me.role === "ADMIN"} />
    </div>
  );
}
