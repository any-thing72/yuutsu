import Reader from "../reader";
import Desk from "../desk";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const { path = [] } = await params;
  const q = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v,
    ]),
  );
  return path[0] === "admin" ? (
    <Desk path={path} q={q} />
  ) : (
    <Reader path={path} q={q} />
  );
}
