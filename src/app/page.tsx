import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** 根路径只做分流：管理员进工作台，其他用户进录入错题。
 *  带上 ?notebook=（录入页自己写的深链）转发给 /import，否则刷新/后退会丢掉预选的错题本。 */
export default async function RootPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
        redirect("/login");
    }
    if (session.user.role === "admin") {
        redirect("/admin");
    }
    const params = await searchParams;
    const raw = params.notebook;
    const notebook = Array.isArray(raw) ? raw[0] : raw;
    redirect(notebook ? `/import?notebook=${encodeURIComponent(notebook)}` : "/import");
}
