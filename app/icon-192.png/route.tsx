import { renderAppIcon } from "@/lib/app-icon";

export const runtime = "edge";
export const contentType = "image/png";
export const dynamic = "force-static";

export function GET() {
  return renderAppIcon(192, false);
}
